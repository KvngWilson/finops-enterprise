"use client";
import { useState, useEffect } from "react";
import { call, type Identity } from "./auth/client";
import { TwoFactorSettings } from "./auth/TwoFactorSettings";
import { MetricStrip, WorkspaceSummary, Steps } from "./workspace";
const rootRoles = [
  "System Administrator",
  "Manager",
  "Operations Reviewer",
  "Senior Reviewer",
  "Compliance Reviewer",
  "Risk Analyst",
  "Auditor",
  "Customer",
];
export default function SecurityWorkspace({
  user,
  initialTab = "profile",
}: {
  user: Identity;
  initialTab?: string;
}) {
  const [tab, setTab] = useState(initialTab),
    [rows, setRows] = useState<any[]>([]),
    [roles, setRoles] = useState<any[]>([]),
    [perms, setPerms] = useState<any[]>([]),
    [detail, setDetail] = useState<any>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState(""),
    [sort, setSort] = useState("email"),
    [roleFilter, setRoleFilter] = useState(""),
    [providerFilter, setProviderFilter] = useState(""),
    [form, setForm] = useState<any>({
      firstName: user.firstName,
      lastName: user.lastName,
    }),
    [selected, setSelected] = useState<string[]>([]),
    [userStep,setUserStep]=useState(0),
    [permissionSearch,setPermissionSearch]=useState("");
  const admin = user.permissions.includes("users.read"),
    audit = user.permissions.includes("audit.read"),
    riskAccess = user.permissions.some((p) =>
      ["risk.cases.assign", "risk.cases.manage"].includes(p),
    );
  async function load() {
    setError("");
    const path: Record<string, string> = {
      sessions: "/api/auth/sessions",
      history: "/api/auth/history",
      users: "/api/users",
      roles: "/api/roles",
      audit: "/api/security/audit",
      cases: "/api/risk-cases",
    };
    const data = path[tab] ? (await call(path[tab])).data : [];
    setRows(data);
    if (tab === "users" || tab === "roles") {
      const [roleData, permissionData] = await Promise.all([
        tab === "roles"
          ? Promise.resolve(data)
          : call("/api/roles").then((r) => r.data),
        tab === "roles"
          ? call("/api/permissions").then((r) => r.data)
          : Promise.resolve([]),
      ]);
      setRoles(roleData);
      setPerms(permissionData);
    }
  }
  useEffect(() => {
    setRows([]);
    setDetail(null);
    setNotice("");
    setForm(
      tab === "profile"
        ? { firstName: user.firstName, lastName: user.lastName }
        : {},
    );
    setSelected([]);
    setUserStep(0);
    setPermissionSearch("");
    load().catch((e) => setError(e.message));
  }, [tab]);
  async function run(fn: () => Promise<void>) {
    setError("");
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }
  const input = (k: string, label: string, type = "text") => (
    <label>
      {label}
      <input
        type={type}
        required={tab === "users" && !detail && ["firstName","lastName","email","customerId"].includes(k)}
        value={form[k] || ""}
        onChange={(e) => setForm({ ...form, [k]: e.target.value })}
      />
    </label>
  );
  const choices = (values: string[]) => (
    <div className="security-choices">
      {values.map((v) => (
        <label key={v}>
          <input
            type="checkbox"
            checked={selected.includes(v)}
            onChange={(e) =>
              setSelected(
                e.target.checked
                  ? [...selected, v]
                  : selected.filter((x) => x !== v),
              )
            }
          />
          {v}
        </label>
      ))}
    </div>
  );
  async function link(p: string) {
    const result = await call("/api/auth/" + p + "/link", "POST");
    location.href = result.url;
  }
  return (
    <section className="panel">
      <h2>Identity &amp; access management</h2>
      <div className="actions">
        {[
          "profile",
          "security",
          "two-factor",
          "sessions",
          "history",
          ...(admin ? ["users", "roles"] : []),
          ...(audit ? ["audit"] : []),
          ...(riskAccess ? ["cases"] : []),
        ].map((t) => (
          <button
            className={t === tab ? "" : "secondary"}
            key={t}
            onClick={() => {
              setRows([]);
              setDetail(null);
              setTab(t);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && <p className="notice">{notice}</p>}
      {tab === "profile" && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await call("/api/auth/me", "PATCH", form);
              setNotice("Profile saved");
            });
          }}
        >
          {input("firstName", "First name")}
          {input("lastName", "Last name")}
          <p>
            {user.email} · {user.roles.join(", ")}
          </p>
          <button>Save profile</button>
        </form>
      )}
      {tab === "two-factor" && <TwoFactorSettings user={user} />}
      {tab === "security" && (
        <>
          <h3>Change password</h3>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await call("/api/auth/password/change", "POST", form);
                setNotice("Password changed. Sign in again.");
              });
            }}
          >
            {input("currentPassword", "Current password", "password")}
            {input("password", "New password", "password")}
            <button>Change password</button>
          </form>
          <h3>Linked providers</h3>
          <p>{user.linkedProviders.join(", ")}</p>
          {["keycloak", "google"].map((p) => (
            <div className="actions" key={p}>
              <button onClick={() => run(() => link(p))}>Link {p}</button>
              <button
                className="secondary"
                onClick={() =>
                  run(async () => {
                    await call("/api/auth/identities/" + p, "DELETE");
                    setNotice("Provider removed. Refresh profile.");
                  })
                }
              >
                Unlink {p}
              </button>
            </div>
          ))}
        </>
      )}
      {tab === "users" && (
        <>
          <div className="cards">
            {["Total", "Active", "Pending", "Suspended", "Disabled"].map(
              (s) => (
                <article key={s}>
                  <small>{s} users</small>
                  <strong>
                    {s === "Total"
                      ? rows.length
                      : rows.filter((r) => r.status === s).length}
                  </strong>
                </article>
              ),
            )}
          </div>
          <h3>{detail ? "Edit user" : "Create / invite user"}</h3>
          {!detail && <Steps labels={["User information","Roles & access","Authentication","Review & create"]} current={userStep}/>}
          {detail && (
            <dl>
              <div>
                <dt>Internal user ID</dt>
                <dd>{detail.id}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{detail.status}</dd>
              </div>
              <div>
                <dt>Linked providers</dt>
                <dd>{detail.linkedProviders.join(", ")}</dd>
              </div>
              <div>
                <dt>Last login</dt>
                <dd>{detail.lastLoginAt || "—"}</dd>
              </div>
            </dl>
          )}
          {detail && <section className="panel"><h3>Effective access policy</h3><p>MFA enrollment: {detail.mfaEnabled ? "Enabled" : "Not enabled"}. Policy: {detail.mfaRequired ? "Required" : "Optional"}.</p>{user.permissions.includes("users.mfa-policy") && <p className="ui-muted">Changing a policy requires a recent sign-in and revokes the selected user’s existing sessions.</p>}{user.permissions.includes("users.mfa-policy") && detail.id !== user.id && (detail.mfaEnabled || detail.mfaRequired) && <button type="button" onClick={()=>{if(window.confirm("Change MFA policy and revoke this user’s active sessions?"))void run(async()=>{const j=await call("/api/users/"+encodeURIComponent(detail.id)+"/mfa-policy","PATCH",{required:!detail.mfaRequired});setDetail(j.data);});}}>{detail.mfaRequired ? "Make MFA optional" : "Require enrolled MFA"}</button>}<details><summary>Effective permissions ({detail.permissions?.length ?? 0})</summary><ul>{(detail.permissions||[]).map((p:string)=><li key={p}>{p}</li>)}</ul></details></section>}
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!detail && userStep < 3) {
                if (userStep === 1 && !selected.length) return;
                setUserStep(s=>s+1);
                return;
              }
              run(async () => {
                if (detail) {
                  await call("/api/users/" + detail.id, "PATCH", form);
                  await call("/api/users/" + detail.id + "/roles", "PUT", {
                    roles: selected,
                  });
                } else {
                  const j = await call("/api/users", "POST", {
                    ...Object.fromEntries(Object.entries(form).filter(([k]) => k !== "customerId" || selected.includes("Customer"))),
                    roles: selected,
                  });
                  setNotice(
                    j.invitationToken
                      ? "Invitation link: " +
                          location.origin +
                          "/?invite=" +
                          j.invitationToken
                      : "User created",
                  );
                }
                setDetail(null);
                setForm({});
                setSelected([]);
                setUserStep(0);
              });
            }}
          >
            {(detail || userStep === 0) && <>
            {input("firstName", "First name")}
            {input("lastName", "Last name")}
            {input("email", "Email", "email")}</>}
            {!detail && userStep === 2 && (
              <>
                {input(
                  "password",
                  "Initial password (blank to invite)",
                  "password",
                )}
                <p className="ui-muted">Leave the initial password blank to create an invitation. MFA enrollment is managed by the user after sign-in.</p>
              </>
            )}
            {(detail || userStep === 1) && <>
              {choices(roles.length ? roles.map((r) => r.name) : rootRoles)}
              {!detail && selected.includes("Customer") && input("customerId", "Existing client ID")}
            </>}
            {!detail && userStep === 3 && <WorkspaceSummary title="Review new user"><dl><div><dt>Name</dt><dd>{form.firstName} {form.lastName}</dd></div><div><dt>Email</dt><dd>{form.email}</dd></div><div><dt>Roles</dt><dd>{selected.join(", ")}</dd></div>{selected.includes("Customer") && <div><dt>Client ID</dt><dd>{form.customerId}</dd></div>}<div><dt>Authentication</dt><dd>{form.password ? "Initial password configured" : "Invitation"}</dd></div></dl></WorkspaceSummary>}
            <div className="actions">{!detail && userStep>0 && <button type="button" className="secondary" onClick={()=>setUserStep(s=>s-1)}>Back</button>}<button disabled={!detail && userStep===1 && !selected.length}>{detail ? "Save user" : userStep===3 ? "Create user" : "Next"}</button></div>
          </form>
          <button
            className="secondary"
            onClick={() => {
              setDetail(null);
              setForm({});
              setSelected([]);
              setUserStep(0);
            }}
          >
            New user
          </button>
          <div className="filters">
            <input
              aria-label="Search users"
              placeholder="Search users"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select aria-label="User status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {["Active", "Pending", "Suspended", "Disabled"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select
              aria-label="Filter role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="">All roles</option>
              {roles.map((r) => (
                <option key={r.name}>{r.name}</option>
              ))}
            </select>
            <select
              aria-label="Filter authentication provider"
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
            >
              <option value="">All providers</option>
              {["local", "keycloak", "google"].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            <select aria-label="Sort users" value={sort} onChange={(e) => setSort(e.target.value)}>
              {["email", "firstName", "status", "lastLoginAt"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  {[
                    "Name",
                    "Email",
                    "Roles",
                    "Status",
                    "Providers",
                    "Last login",
                    "Actions",
                  ].map((s) => (
                    <th key={s}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows
                  .filter(
                    (r) =>
                      r.id &&
                      Array.isArray(r.roles) &&
                      Array.isArray(r.linkedProviders) &&
                      (!status || r.status === status) &&
                      (!roleFilter || r.roles?.includes(roleFilter)) &&
                      (!providerFilter ||
                        r.linkedProviders?.includes(providerFilter)) &&
                      JSON.stringify(r)
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                  )
                  .sort((a, b) =>
                    String(a[sort] || "").localeCompare(String(b[sort] || "")),
                  )
                  .map((r) => (
                    <tr key={r.id}>
                      <td>
                        {r.firstName} {r.lastName}
                      </td>
                      <td>{r.email}</td>
                      <td>{r.roles.join(", ")}</td>
                      <td>
                        <span className={"badge " + r.status.toLowerCase()}>
                          {r.status}
                        </span>
                      </td>
                      <td>{r.linkedProviders.join(", ")}</td>
                      <td>{r.lastLoginAt || "—"}</td>
                      <td>
                        <button
                          onClick={() => {
                            setDetail(r);
                            setUserStep(0);
                            setForm({
                              firstName: r.firstName,
                              lastName: r.lastName,
                              email: r.email,
                            });
                            setSelected(r.roles);
                          }}
                        >
                          View / edit
                        </button>
                        <button
                          onClick={() =>
                            run(async () => {
                              await call(
                                "/api/users/" + r.id + "/status",
                                "PATCH",
                                {
                                  status:
                                    r.status === "Active"
                                      ? "Suspended"
                                      : "Active",
                                },
                              );
                            })
                          }
                        >
                          {r.status === "Active" ? "Suspend" : "Activate"}
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {tab === "roles" && (
        <>
          <h3>Role management and permission matrix</h3>
          <MetricStrip label="Role directory summary" items={[{label:"Returned roles",value:roles.length},{label:"System roles",value:roles.filter(r=>r.system).length},{label:"Custom roles",value:roles.filter(r=>!r.system).length},{label:"Available permissions",value:perms.length}]}/>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await call(
                  detail
                    ? "/api/roles/" + encodeURIComponent(detail._id)
                    : "/api/roles",
                  detail ? "PATCH" : "POST",
                  { name: form.name, permissions: selected },
                );
                setDetail(null);
                setSelected([]);
                setForm({});
              });
            }}
          >
            {input("name", "Custom role name")}
            <label>Filter permissions<input value={permissionSearch} onChange={e=>setPermissionSearch(e.target.value)} placeholder="Search permission names"/></label>
            <p>{selected.length} permissions selected. Filtering does not remove selections.</p>
            {choices(perms.filter(p=>p.name.toLowerCase().includes(permissionSearch.toLowerCase())).map(p=>p.name))}
            <button>
              {detail ? "Save permissions" : "Create custom role"}
            </button>
          </form>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Permission</th>
                  {roles.map((r) => (
                    <th key={r._id}>{r.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {perms.filter(p=>p.name.toLowerCase().includes(permissionSearch.toLowerCase())).map((p) => (
                  <tr key={p._id}>
                    <td>{p.name}</td>
                    {roles.map((r) => (
                      <td key={r._id}>
                        {r.permissions.includes(p.name) ? "✓" : "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {roles
            .filter((r) => !r.system)
            .map((r) => (
              <button
                key={r._id}
                onClick={() => {
                  setDetail(r);
                  setForm({ name: r.name });
                  setSelected(r.permissions);
                }}
              >
                Edit {r.name}
              </button>
            ))}
        </>
      )}
      {tab === "cases" && (
        <>
          <h3>Assigned risk cases</h3>
          <MetricStrip label="Assigned cases overview" items={[{label:"Returned cases",value:rows.length},...(["Open","Investigating","Resolved"] as const).map(status=>({label:status,value:rows.filter(r=>r.status===status).length}))]}/>
          {user.permissions.includes("risk.cases.assign") && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await call("/api/risk-cases", "POST", form);
                  setForm({});
                });
              }}
            >
              {input("title", "Case title")}
              {input("assessmentId", "Assessment ID")}
              {input("assignedUserId", "Risk Analyst user ID")}
              <button>Create and assign case</button>
            </form>
          )}
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  {[
                    "Title",
                    "Assessment",
                    "Assigned user",
                    "Status",
                    "Action",
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r._id}>
                    <td>{r.title}</td>
                    <td>{r.assessmentId}</td>
                    <td>{r.assignedUserId}</td>
                    <td>{r.status}</td>
                    <td>
                      {user.permissions.includes("risk.cases.manage") && (
                        <button
                          onClick={() => {
                            setDetail(r);
                            setForm({ status: r.status, notes: r.notes });
                          }}
                        >
                          Investigate
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {detail && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await call("/api/risk-cases/" + detail._id, "PATCH", form);
                  setDetail(null);
                });
              }}
            >
              <WorkspaceSummary title="Investigation context"><dl><div><dt>Case</dt><dd>{detail.title}</dd></div><div><dt>Assessment</dt><dd>{detail.assessmentId}</dd></div><div><dt>Assigned user</dt><dd>{detail.assignedUserId}</dd></div></dl></WorkspaceSummary>
              <label>
                Status
                <select
                  value={form.status || "Open"}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                >
                  {["Open", "Investigating", "Resolved"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                Investigation notes
                <textarea
                  value={form.notes || ""}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </label>
              <button>Save case</button>
            </form>
          )}
        </>
      )}
      {["sessions", "history", "audit"].includes(tab) && (
        <>
          <input
            aria-label="Filter records"
            placeholder="Filter records"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  {(tab === "sessions"
                    ? [
                        "Provider",
                        "Device",
                        "Created",
                        "Activity",
                        "Expires",
                        "Current",
                        "Action",
                      ]
                    : [
                        "Timestamp",
                        "Actor",
                        "Event",
                        "Provider",
                        "Result",
                        "Details",
                      ]
                  ).map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows
                  .filter((r) =>
                    JSON.stringify(r)
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )
                  .map((r) => (
                    <tr key={r._id}>
                      {tab === "sessions" ? (
                        <>
                          <td>{r.provider}</td>
                          <td>{r.device}</td>
                          <td>{r.createdAt}</td>
                          <td>{r.lastActivity}</td>
                          <td>{r.expiresAt}</td>
                          <td>{r.current ? "Current" : ""}</td>
                          <td>
                            <button
                              onClick={() =>
                                run(async () => {
                                  await call(
                                    "/api/auth/sessions/" + r._id,
                                    "DELETE",
                                  );
                                })
                              }
                            >
                              Revoke
                            </button>
                          </td>
                        </>
                      ) : (
                        <>
                          <td>{r.timestamp}</td>
                          <td>{r.actorUserId}</td>
                          <td>{r.eventType}</td>
                          <td>{r.provider}</td>
                          <td>{r.result}</td>
                          <td>{JSON.stringify(r.metadata)}</td>
                        </>
                      )}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
