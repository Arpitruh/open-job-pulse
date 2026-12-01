import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { plannerAction, mutatePlanner, reminderWhere } from "@/lib/application-planner";
export async function POST(req: NextRequest) {
  const userId=(await getServerSession(authOptions))?.user?.id;
  if (!userId) return NextResponse.json({error:"Unauthorized"},{status:401});
  const parsed=plannerAction.safeParse(await req.json().catch(()=>null));
  if (!parsed.success) return NextResponse.json({error:"Check the event date and required fields."},{status:400});
  try {
    const result=await db.$transaction(tx=>mutatePlanner(tx,userId,parsed.data));
    if (result.status==="missing") return NextResponse.json({error:"Application or event not found."},{status:404});
    if (result.status==="conflict") return NextResponse.json({error:"This event has changed. Refresh and try again."},{status:409});
    return NextResponse.json({ok:true,event:result.event},{headers:{"Cache-Control":"private, no-store"}});
  } catch(error) {
    if (error instanceof Error && error.message==="Invalid event date") return NextResponse.json({error:"Choose a date within one year in the past or three years in the future."},{status:400});
    console.error("[Planner] Mutation failed");
    return NextResponse.json({error:"Could not save the event."},{status:500});
  }
}

export async function GET() {
  const userId=(await getServerSession(authOptions))?.user?.id;
  if(!userId) return NextResponse.json({error:"Unauthorized"},{status:401});
  const due=await db.applicationEvent.count({where:reminderWhere(userId,new Date())});
  return NextResponse.json({due},{headers:{"Cache-Control":"private, no-store"}});
}
