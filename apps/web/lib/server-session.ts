import { cache } from "react";
import { getServerSession } from "next-auth";
import { authOptions } from "./auth";

/** React cache is request scoped: layout and page share one current-session check. */
export const getPageSession = cache(() => getServerSession(authOptions));
