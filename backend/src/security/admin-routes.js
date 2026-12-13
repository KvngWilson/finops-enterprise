import { newUserIdentity } from "../models/user-identity.js";
import {mfaPolicyUpdate} from "./mfa-policy.js";
import express from "express";
import nodemailer from "nodemailer";
import { randomUUID } from "node:crypto";
import { fail } from "../domain/errors.js";
import { hashPassword, secret, digest } from "./crypto.js";
import { editablePermission } from "./policy.js";

export function mountAdmin(
  app,
  {
    db,
    users,
    roles,
    identities,
    resets,
    audit,
    auth,
    need,
    safeUser,
    requireText,
    email,
    now,
    date,
    origin,
    event,
    revokeUser,
  },
) {
  const r = express.Router();
  app.use("/api", r);
  r.use(["/users", "/roles", "/permissions", "/security"], auth);
  r.use("/users", (req, res, next) =>
    need(
      req.method === "GET"
        ? "users.read"
        : req.method === "POST"
          ? "users.create"
          : req.path.endsWith("/mfa-policy")
            ? "users.mfa-policy"
            : req.path.endsWith("/status")
            ? "users.status"
            : req.path.endsWith("/roles")
              ? "users.roles"
              : "users.update",
    )(req, res, next),
  );
  r.use("/roles", (req, res, next) =>
    need(
      req.method === "GET"
        ? "roles.read"
        : req.method === "POST"
          ? "roles.create"
          : req.path.endsWith("/permissions")
            ? "permissions.assign"
            : "roles.update",
    )(req, res, next),
  );
  r.use("/permissions", need("permissions.read"));
  r.use("/security", need("audit.read"));
  const getUser = async (id) => {
    const u = await users.findOne({ userId: id });
    if (!u) fail(404, "NOT_FOUND", "User not found");
    return u;
  };
  const validRoles = async (v) => {
    if (
      !Array.isArray(v) ||
      !v.length ||
      v.some((x) => typeof x !== "string") ||
      (await roles.countDocuments({ _id: { $in: [...new Set(v)] } })) !==
        new Set(v).size
    )
      fail(400, "VALIDATION", "Invalid roles");
    if (v.includes("Customer") && v.length !== 1)
      fail(400, "VALIDATION", "Customer role must be isolated");
    return [...new Set(v)];
  };
  r.get("/users", async (req, res) => {
    const data = await users.find().sort({ email: 1 }).limit(500).toArray();
    res.json({ data: await Promise.all(data.map(safeUser)) });
  });
  r.get("/users/:id", async (req, res) =>
    res.json({ data: await safeUser(await getUser(req.params.id)) }),
  );
  r.post("/users", async (req, res) => {
    const b = req.body,
      assigned = await validRoles(b.roles);
    const u = {
      ...newUserIdentity(),
      email: email(b.email),
      firstName: requireText(b.firstName),
      lastName: requireText(b.lastName),
      roles: assigned,
      status: b.password ? "Active" : "Pending",
      createdAt: now(),
      updatedAt: now(),
      lastLoginAt: null,
    };
    if (assigned.includes("Customer")) {
      u.customerId = requireText(b.customerId);
      if (!(await db.collection("clients").findOne({ clientId: u.customerId })))
        fail(400, "VALIDATION", "Unknown customer");
    }
    if (b.password) u.passwordHash = await hashPassword(b.password);
    await users.insertOne(u);
    let invitationToken;
    if (!b.password) {
      invitationToken = secret();
      await resets.insertOne({
        _id: digest(invitationToken),
        userId: u.userId,
        kind: "invite",
        expiresAt: date(86400000),
      });
      if (process.env.SMTP_URL && process.env.SMTP_FROM) {
        try {
          await nodemailer.createTransport(process.env.SMTP_URL).sendMail({
            from: process.env.SMTP_FROM,
            to: u.email,
            subject: "FinOps account invitation",
            text:
              "Activate your account: " +
              origin() +
              "/?invite=" +
              encodeURIComponent(invitationToken),
          });
        } catch {
          await event(req, "AUTH_INVITATION_DELIVERY_FAILURE", "Failure", {
            userId: u.userId,
          });
        }
      }
    }
    await event(req, "AUTH_USER_CREATED", "Success", { userId: u.userId });
    res.status(201).json({ data: await safeUser(u), invitationToken });
  });
  r.patch("/users/:id", async (req, res) => {
    const u = await getUser(req.params.id);
    await users.updateOne(
      { userId: u.userId },
      {
        $set: {
          firstName: requireText(req.body.firstName),
          lastName: requireText(req.body.lastName),
          ...(req.body.email !== undefined
            ? { email: email(req.body.email) }
            : {}),
          updatedAt: now(),
        },
      },
    );
    await event(req, "AUTH_USER_UPDATED", "Success", { userId: u.userId });
    res.json({ data: await safeUser(await getUser(u.userId)) });
  });
  r.patch("/users/:id/mfa-policy", async (req,res)=>{
    if (!req.authCreatedAt || Date.now()-Date.parse(req.authCreatedAt)>600000) fail(403,"MFA_REAUTH","Sign in again before changing a user security policy");
    const u=await getUser(req.params.id);
    if (!req.body || Object.keys(req.body).length!==1) fail(400,"VALIDATION","Only required is accepted");
    const {filter,update}=mfaPolicyUpdate(u,req.user.userId,req.body.required);
    const result=await users.updateOne(filter,update);
    if(result.matchedCount!==1) fail(409,"MFA_STATE","User security state changed; reload and retry");
    await revokeUser(u.userId,false);
    await event(req,"AUTH_MFA_POLICY_UPDATED","Success",{userId:u.userId,required:req.body.required});
    res.json({data:await safeUser(await getUser(u.userId))});
  });
  r.patch("/users/:id/status", async (req, res) => {
    const u = await getUser(req.params.id),
      status = req.body.status;
    if (
      !["Active", "Suspended", "Disabled", "Pending"].includes(status) ||
      u.userId === req.user.userId
    )
      fail(400, "VALIDATION", "Invalid status or self-modification");
    if (
      status === "Active" &&
      !u.passwordHash &&
      !(await identities.countDocuments({ userId: u.userId }))
    )
      fail(400, "VALIDATION", "User has no credentials");
    await users.updateOne(
      { userId: u.userId },
      { $set: { status, updatedAt: now() } },
    );
    if (status !== "Active") await revokeUser(u.userId);
    await event(req, "AUTH_USER_STATUS", "Success", {
      userId: u.userId,
      old: u.status,
      status,
    });
    res.json({ data: await safeUser(await getUser(u.userId)) });
  });
  r.put("/users/:id/roles", async (req, res) => {
    const u = await getUser(req.params.id),
      assigned = await validRoles(req.body.roles);
    if (
      u.userId === req.user.userId ||
      assigned.includes("Customer") !== u.roles.includes("Customer")
    )
      fail(
        400,
        "VALIDATION",
        "Cannot change own roles or customer identity type",
      );
    await users.updateOne(
      { userId: u.userId },
      { $set: { roles: assigned, updatedAt: now() } },
    );
    await event(req, "AUTH_ROLE_ASSIGNMENT", "Success", {
      userId: u.userId,
      old: u.roles,
      roles: assigned,
    });
    res.json({ data: await safeUser(await getUser(u.userId)) });
  });
  r.get("/roles", async (req, res) =>
    res.json({ data: await roles.find().toArray() }),
  );
  r.get("/permissions", async (req, res) =>
    res.json({ data: await db.collection("permissions").find().toArray() }),
  );
  r.get("/roles/:id", async (req, res) => {
    const role = await roles.findOne({ _id: req.params.id });
    if (!role) fail(404, "NOT_FOUND", "Role not found");
    res.json({ data: role });
  });
  function validatePermissions(p) {
    if (!Array.isArray(p) || p.some((x) => !editablePermission(x)))
      fail(
        400,
        "VALIDATION",
        "Reserved permissions cannot be assigned to custom roles",
      );
    return [...new Set(p)];
  }
  r.post("/roles", async (req, res) => {
    const name = requireText(req.body.name),
      p = validatePermissions(req.body.permissions);
    await roles.insertOne({ _id: name, name, permissions: p, system: false });
    await event(req, "AUTH_PERMISSION_MODIFICATION", "Success", {
      role: name,
      permissions: p,
    });
    res.status(201).json({ data: { name, permissions: p } });
  });
  async function editRole(req, res) {
    const role = await roles.findOne({ _id: req.params.id });
    if (!role) fail(404, "NOT_FOUND", "Role not found");
    if (role.system)
      fail(403, "FORBIDDEN", "Mandatory role permissions are fixed");
    const p = validatePermissions(req.body.permissions);
    await roles.updateOne({ _id: role._id }, { $set: { permissions: p } });
    await event(req, "AUTH_PERMISSION_MODIFICATION", "Success", {
      role: role._id,
      old: role.permissions,
      permissions: p,
    });
    res.json({ data: { ...role, permissions: p } });
  }
  r.patch("/roles/:id", editRole);
  r.put("/roles/:id/permissions", editRole);
  r.get("/security/audit", async (req, res) => {
    const f = {};
    for (const k of ["eventType", "result", "provider", "actorUserId"])
      if (typeof req.query[k] === "string" && req.query[k]) f[k] = req.query[k];
    res.json({
      data: await audit.find(f).sort({ timestamp: -1 }).limit(500).toArray(),
    });
  });
  r.get("/security/audit/:id", async (req, res) => {
    const row = await audit.findOne({ _id: req.params.id });
    if (!row) fail(404, "NOT_FOUND", "Event not found");
    res.json({ data: row });
  });
}
