import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { eventWhere } from "@/lib/application-planner";
import { buildCalendar } from "@/lib/calendar-export";
export async function GET(req:NextRequest) {
  const userId=(await getServerSession(authOptions))?.user?.id;
  if(!userId) return NextResponse.json({error:"Unauthorized"},{status:401});
  const id=req.nextUrl.searchParams.get("id");
  if(!id || id.length>100) return NextResponse.json({error:"Invalid event"},{status:400});
  const event=await db.applicationEvent.findFirst({where:{...eventWhere(userId),id,status:"PENDING"},include:{jobMatch:{select:{jobListing:{select:{jobTitle:true,companyName:true}}}}}});
  if (!event) return NextResponse.json({error:"Event not found"},{status:404});
  return new NextResponse(buildCalendar(event),{headers:{"Content-Type":"text/calendar; charset=utf-8","Content-Disposition":"attachment; filename=\"open-job-pulse-event.ics\"","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
}
