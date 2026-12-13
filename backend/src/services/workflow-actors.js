import { fail } from "../domain/errors.js";

export function createWorkflowActors({
  db,
}) {
  async function actor(actorId, requiredRole) {
    const u = await db
      .collection("users")
      .findOne({ userId: actorId, status: "Active" });
    const map = {
      "System Administrator": "PolicyAdministrator",
      "Operations Reviewer": "OperationsReviewer",
      "Senior Reviewer": "SeniorReviewer",
      "Compliance Reviewer": "ComplianceReviewer",
    };
    const authorized = u?.roles.map((r) => map[r]).filter(Boolean) || [];
    const role = requiredRole
      ? authorized.find((r) => r === requiredRole)
      : authorized[0];
    const a = role
      ? { actorId, name: u.firstName + " " + u.lastName, role }
      : null;
    if (!a)
      fail(
        403,
        "INVALID_ACTOR",
        "An active authenticated user with the required workflow role is required.",
      );
    return a;
  }
  async function admin(actorId) {
    const a = await actor(actorId, "PolicyAdministrator");
    if (a.role !== "PolicyAdministrator")
      fail(403, "FORBIDDEN", "Policy Administrator role is required.");
    return a;
  }
  return { actor, admin };
}
