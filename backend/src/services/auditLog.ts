export async function writeSecurityEvent(req: any, action: string, actorUid?: string, metadata: Record<string, unknown> = {}) {
  try {
    const collection = req.app?.locals?.securityEventCollection;
    if (!collection) return;
    await collection.insertOne({
      action,
      actorUid: actorUid || null,
      metadata,
      createdAt: new Date(),
    });
  } catch (error) {
    // Audit logging must never expose secrets or break the user's primary action.
    console.error("Security audit event could not be stored:", error instanceof Error ? error.message : "unknown error");
  }
}
