import { useCallback, useEffect, useState } from "react";
import { axiosClient } from "../lib/axiosClient";
import type { AuthResult, PaymentDTO, User } from "../types/pi";

type SignInResponse = { message?: string; user?: User; requiresTwoFactor?: boolean };

export const useAuth = () => {
  const [user, setUser] = useState<User | null>(null);
  const [showSignIn, setShowSignIn] = useState(false);
  const [requiresTwoFactor, setRequiresTwoFactor] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    let active = true;
    axiosClient.get("/user/me").then((response) => {
      const restoredUser = response.data?.user;
      if (active && restoredUser?.uid && restoredUser?.username && Array.isArray(restoredUser.roles)) setUser(restoredUser);
    }).catch(() => { if (active) setUser(null); });
    return () => { active = false; };
  }, []);

  const onIncompletePaymentFound = useCallback(async (payment: PaymentDTO) => {
    try { await axiosClient.post("/payments/incomplete", { payment }); }
    catch (err) { console.error("Incomplete payment error:", err); }
  }, []);

  const signInUser = useCallback(async (authResult: AuthResult) => {
    try {
      const response = await axiosClient.post<SignInResponse>("/user/signin", { authResult });
      if (response.data?.requiresTwoFactor) {
        setUser(null);
        setRequiresTwoFactor(true);
        setShowSignIn(false);
        return;
      }
      const verifiedUser = response.data?.user;
      if (!verifiedUser?.uid || !verifiedUser?.username || !Array.isArray(verifiedUser.roles)) throw new Error("Server haijarudisha taarifa sahihi za akaunti.");
      setUser(verifiedUser);
      setShowSignIn(false);
    } catch (err: any) {
      console.error("Server sign-in error:", err);
      setUser(null);
      window.alert(err?.response?.data?.message || err?.message || "Server imeshindwa kuthibitisha akaunti ya Pi.");
    }
  }, []);

  const verifyTwoFactor = useCallback(async (code: string) => {
    setIsLoading(true);
    try {
      const response = await axiosClient.post("/user/2fa/challenge", { code });
      const verifiedUser = response.data?.user;
      if (!verifiedUser?.uid || !verifiedUser?.username || !Array.isArray(verifiedUser.roles)) throw new Error("Uthibitisho haujakamilika.");
      setUser(verifiedUser);
      setRequiresTwoFactor(false);
      return true;
    } catch (err: any) {
      window.alert(err?.response?.data?.message || "Msimbo si sahihi au muda wake umeisha.");
      return false;
    } finally { setIsLoading(false); }
  }, []);

  const signIn = useCallback(async () => {
    if (isLoading) return;
    setIsLoading(true);
    try {
      const pi = (window as any).Pi;
      if (!pi || typeof pi.authenticate !== "function") throw new Error("Pi SDK haijapatikana. Fungua app ndani ya Pi Browser.");
      const authentication = pi.authenticate(["username", "payments"], onIncompletePaymentFound);
      const authResult = await authentication;
      if (!authResult?.accessToken || !authResult?.user?.uid) throw new Error("Pi haikurudisha taarifa kamili za uthibitisho.");
      await signInUser(authResult);
    } catch (err: any) {
      console.error("Pi authentication error:", err);
      window.alert(err?.message || "Imeshindikana kuanzisha kuingia kwa Pi.");
    } finally { setIsLoading(false); }
  }, [isLoading, onIncompletePaymentFound, signInUser]);

  const signOut = useCallback(async () => {
    setIsLoading(true);
    try { await axiosClient.post("/user/signout"); setUser(null); setRequiresTwoFactor(false); }
    catch (err) { console.error("Sign out error:", err); }
    finally { setIsLoading(false); }
  }, []);

  return {
    user, isAuthenticated: Boolean(user), showSignIn, requiresTwoFactor,
    signIn, signOut, verifyTwoFactor,
    closeSignIn: () => setShowSignIn(false),
    requireAuth: () => setShowSignIn(true),
    isLoading,
  };
};
