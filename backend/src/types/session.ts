import { UserData } from "./user";

declare module "express-session" {
  export interface SessionData {
    currentUser: UserData | null;
    pendingTwoFactor?: {
      uid: string;
      username: string;
      roles: string[];
      expiresAt: number;
    };
  }
}
