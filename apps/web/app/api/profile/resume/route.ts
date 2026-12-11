import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { extractSkills, errorMessage } from "@ojp/ai";
import { enqueueProfileRefresh } from "@/lib/profile-refresh";

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const formData = await req.formData();
  const file = formData.get("resume") as File | null;

  if (!file) {
    return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
  }

  const maxSize = 5 * 1024 * 1024; // 5MB
  if (file.size > maxSize) {
    return NextResponse.json(
      { error: "File too large. Max 5MB." },
      { status: 400 }
    );
  }

  let rawText = "";

  try {
    const ext = file.name.split(".").pop()?.toLowerCase();

    if (ext === "txt" || ext === "md") {
      rawText = await file.text();
    } else if (ext === "pdf") {
      // Use unpdf for PDF parsing
      const { extractText } = await import("unpdf");
      const buffer = await file.arrayBuffer();
      const { text } = await extractText(new Uint8Array(buffer), {
        mergePages: true,
      });
      rawText = text;
    } else if (ext === "docx") {
      // Basic DOCX text extraction
      const buffer = await file.arrayBuffer();
      const { default: JSZip } = await import("jszip");
      const zip = await JSZip.loadAsync(buffer);
      const docXml = await zip.file("word/document.xml")?.async("text");
      rawText = docXml
        ?.replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim() ?? "";
    } else {
      return NextResponse.json(
        { error: "Unsupported file type. Use PDF, DOCX, or Markdown." },
        { status: 400 }
      );
    }
  } catch (err) {
    return NextResponse.json(
      { error: `Failed to parse file: ${errorMessage(err)}` },
      { status: 500 }
    );
  }

  const parsedSkills = extractSkills(rawText);

  await db.userProfile.update({
    where: { userId: session.user.id },
    data: {
      rawResumeText: rawText.slice(0, 50_000),
      parsedSkills,
    },
  });

  // Re-embed the profile and match it against recent listings in the background.
  await enqueueProfileRefresh(session.user.id);

  return NextResponse.json({
    success: true,
    parsedSkills,
    charCount: rawText.length,
  });
}