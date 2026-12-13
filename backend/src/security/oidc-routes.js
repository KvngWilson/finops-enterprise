import { randomUUID } from "node:crypto";
import { jwtVerify, createRemoteJWKSet } from "jose";
import { fail } from "../domain/errors.js";
import { digest, secret } from "./crypto.js";
import { validAuthVersion } from "./mfa.js";

function providerConfig(p) {
  if (p === "google")
    return {
      issuer: "https://accounts.google.com",
      authorize: "https://accounts.google.com/o/oauth2/v2/auth",
      token: "https://oauth2.googleapis.com/token",
      jwks: "https://www.googleapis.com/oauth2/v3/certs",
      id: process.env.GOOGLE_CLIENT_ID,
      secret: process.env.GOOGLE_CLIENT_SECRET,
    };
  const external =
      (process.env.KEYCLOAK_PUBLIC_URL || "http://localhost:8081") +
      "/realms/finops-enterprise",
    internal =
      (process.env.KEYCLOAK_INTERNAL_URL || "http://keycloak:8080") +
      "/realms/finops-enterprise";
  return {
    issuer: external,
    authorize: external + "/protocol/openid-connect/auth",
    token: internal + "/protocol/openid-connect/token",
    jwks: internal + "/protocol/openid-connect/certs",
    id: "finops-web",
    secret: process.env.KEYCLOAK_CLIENT_SECRET,
  };
}

export function mountOidcRoutes(r, {
  identities,
  sessions,
  active,
  auth,
  limiter,
  event,
  save,
  loginSession,
  beginMfa,
  origin,
  now,
  date,
}) {
  for (const p of ["keycloak", "google"]) {
    async function start(req, res, link) {
      const c = providerConfig(p);
      if (!c.id || !c.secret)
        fail(503, "PROVIDER_UNCONFIGURED", "Provider not configured");
      const state = secret(),
        nonce = secret(),
        verifier = secret();
      req.session.oidc = {
        p,
        state,
        nonce,
        verifier,
        linkUser: link ? req.user.userId : null,
        expires: Date.now() + 300000,
      };
      await save(req);
      const params = new URLSearchParams({
        client_id: c.id,
        redirect_uri: origin() + "/api/auth/" + p + "/callback",
        response_type: "code",
        scope: "openid email profile",
        state,
        nonce,
        code_challenge: Buffer.from(digest(verifier), "hex").toString(
          "base64url",
        ),
        code_challenge_method: "S256",
      });
      if (link) res.json({ url: c.authorize + "?" + params });
      else res.redirect(c.authorize + "?" + params);
    }
    r.get("/" + p, limiter, (req, res) => start(req, res, false));
    r.post("/" + p + "/link", auth, limiter, async (req, res) => {
      if (req.authMethod === "jwt")
        fail(400, "SESSION_REQUIRED", "Use session login to link identities");
      await start(req, res, true);
    });
    r.get("/" + p + "/callback", limiter, async (req, res) => {
      req.authMethod = p;
      try {
        const flow = req.session.oidc;
        delete req.session.oidc;
        await save(req);
        if (
          !flow ||
          flow.p !== p ||
          flow.state !== req.query.state ||
          flow.expires < Date.now() ||
          typeof req.query.code !== "string"
        )
          throw Error("Invalid callback");
        const c = providerConfig(p);
        const response = await fetch(c.token, {
          method: "POST",
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code: req.query.code,
            client_id: c.id,
            client_secret: c.secret,
            redirect_uri: origin() + "/api/auth/" + p + "/callback",
            code_verifier: flow.verifier,
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw Error("Provider rejected request");
        const token = await response.json();
        const { payload } = await jwtVerify(
          token.id_token,
          createRemoteJWKSet(new URL(c.jwks)),
          {
            issuer: c.issuer,
            audience: c.id,
            algorithms: ["RS256"],
            requiredClaims: ["sub", "exp", "iat", "nonce"],
          },
        );
        if (
          payload.nonce !== flow.nonce ||
          typeof payload.sub !== "string" ||
          (payload.azp && payload.azp !== c.id)
        )
          throw Error("Invalid claims");
        let identity = await identities.findOne({
          provider: p,
          providerSubject: payload.sub,
        });
        if (flow.linkUser) {
          const registry = await sessions.findOne({
            _id: digest(req.sessionID),
            userId: flow.linkUser,
            revoked: false,
            expiresAt: { $gt: now() },
            lastActivity: { $gt: date(-1800000) },
          });
          if (
            !registry ||
            req.session.userId !== flow.linkUser ||
            !(await active(flow.linkUser).then(
              (u) => u && validAuthVersion(u, registry),
            )) ||
            (identity && identity.userId !== flow.linkUser)
          )
            throw Error("Link denied");
          if (!identity)
            await identities.insertOne({
              _id: randomUUID(),
              provider: p,
              providerSubject: payload.sub,
              userId: flow.linkUser,
              linkedAt: now(),
            });
          identity = { userId: flow.linkUser };
          req.user = await active(flow.linkUser);
          await event(req, "AUTH_IDENTITY_LINKED");
        }
        const u = identity && (await active(identity.userId));
        if (!u) throw Error("Unknown or disabled identity");
        if (u.mfa) {
          await beginMfa(req, res, u, p, true);
          return res.redirect("/?mfa=1");
        }
        await loginSession(req, u, p, res);
        res.redirect("/");
      } catch {
        await event(req, "AUTH_LOGIN_FAILURE", "Failure", {
          category: "oidc_callback",
        });
        res.redirect("/?authError=provider");
      }
    });
  }
  r.delete("/identities/:provider", auth, async (req, res) => {
    if (!req.user.passwordHash)
      fail(409, "LAST_CREDENTIAL", "Set a local password before unlinking");
    await identities.deleteOne({
      userId: req.user.userId,
      provider: req.params.provider,
    });
    await event(req, "AUTH_IDENTITY_UNLINKED", "Success", {
      provider: req.params.provider,
    });
    res.sendStatus(204);
  });
}
