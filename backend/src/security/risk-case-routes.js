import express from "express";
import { randomUUID } from "node:crypto";
import { fail } from "../domain/errors.js";

export function mountRiskCases(app, {
  db,
  auth,
  need,
  has,
  deny,
  active,
  requireText,
  event,
  now,
}) {
  const cases = db.collection("risk_cases"),
    router = express.Router();
  app.use("/api/risk-cases", router);
  router.use(auth);
  const assignedFilter = (req) =>
    has(req, "risk.cases.assign")
      ? {}
      : has(req, "risk.cases.manage")
        ? { assignedUserId: req.user.userId }
        : null;
  router.get("/", async (req, res) => {
    const f = assignedFilter(req);
    if (!f) return deny(req);
    res.json({
      data: await cases.find(f).sort({ updatedAt: -1 }).limit(500).toArray(),
    });
  });
  router.post("/", need("risk.cases.assign"), async (req, res) => {
    const assessmentId = requireText(req.body.assessmentId),
      assignee = requireText(req.body.assignedUserId);
    if (!(await db.collection("risk_assessments").findOne({ assessmentId })))
      fail(404, "NOT_FOUND", "Assessment not found");
    const u = await active(assignee);
    if (!u?.roles.includes("Risk Analyst"))
      fail(400, "VALIDATION", "Assign an active Risk Analyst");
    const record = {
      _id: randomUUID(),
      assessmentId,
      assignedUserId: assignee,
      status: "Open",
      title: requireText(req.body.title),
      notes: "",
      createdAt: now(),
      updatedAt: now(),
    };
    await cases.insertOne(record);
    await event(req, "RISK_CASE_ASSIGNED", "Success", {
      caseId: record._id,
      assignee,
    });
    res.status(201).json({ data: record });
  });
  router.patch("/:id", async (req, res) => {
    if (!has(req, "risk.cases.manage")) return deny(req);
    const status = req.body.status;
    if (!["Open", "Investigating", "Resolved"].includes(status))
      fail(400, "VALIDATION", "Invalid case status");
    const record = await cases.findOneAndUpdate(
      { _id: req.params.id, assignedUserId: req.user.userId },
      {
        $set: {
          status,
          notes:
            typeof req.body.notes === "string"
              ? req.body.notes.slice(0, 4000)
              : "",
          updatedAt: now(),
        },
      },
      { returnDocument: "after" },
    );
    if (!record) return deny(req, 404);
    await event(req, "RISK_CASE_UPDATED", "Success", {
      caseId: record._id,
      status,
    });
    res.json({ data: record });
  });
}
