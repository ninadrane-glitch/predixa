"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CreateInvitationSchema,
  type InvitationSummary,
  type OrganizationMemberSummary,
  ORG_ROLES,
  type OrgRole,
} from "@aii/shared";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { ApiError, apiRequest } from "@/lib/api-client";

const INVITABLE_ROLES: Exclude<OrgRole, "OWNER">[] = [
  "ADMIN",
  "MANAGER",
  "ANALYST",
  "VIEWER",
];

export default function TeamPage() {
  const { user } = useAppSession();
  const [members, setMembers] = useState<OrganizationMemberSummary[]>([]);
  const [invitations, setInvitations] = useState<InvitationSummary[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Exclude<OrgRole, "OWNER">>("ANALYST");
  const [devToken, setDevToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const role = user?.activeOrganization?.role ?? "VIEWER";
  const canManageTeam = role === "OWNER" || role === "ADMIN";

  const load = useCallback(async () => {
    setError(null);
    try {
      const m = await apiRequest<OrganizationMemberSummary[]>("/organizations/members");
      setMembers(m);
      if (canManageTeam) {
        const inv = await apiRequest<InvitationSummary[]>("/organizations/invitations");
        setInvitations(inv);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load team.");
    }
  }, [canManageTeam]);

  useEffect(() => {
    void load();
  }, [load, user?.activeOrganization?.organizationId]);

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setDevToken(null);

    const parsed = CreateInvitationSchema.safeParse({
      email: inviteEmail,
      role: inviteRole,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid invitation.");
      return;
    }

    try {
      const created = await apiRequest<InvitationSummary>(
        "/organizations/invitations",
        { method: "POST", body: parsed.data },
      );
      setInviteEmail("");
      setSuccess(`Invitation sent to ${created.email} (${created.role}).`);
      if (created.devPreviewToken) {
        setDevToken(created.devPreviewToken);
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to send invite.");
    }
  }

  async function handleRoleChange(memberId: string, nextRole: OrgRole) {
    setError(null);
    setSuccess(null);
    try {
      await apiRequest(`/organizations/members/${memberId}/role`, {
        method: "PATCH",
        body: { role: nextRole },
      });
      setSuccess("Updated member role.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update role.");
    }
  }

  return (
    <div>
      <PageHeader
        title="Team & Roles"
        description="Manage organization members and role permissions (Owner, Admin, Manager, Analyst, Viewer)."
      />

      {error && (
        <div role="alert" className="mb-4 rounded-lg border border-red-500/30 bg-(--danger-soft) px-4 py-3 text-sm text-(--danger)">
          {error}
        </div>
      )}
      {success && (
        <div role="status" className="mb-4 rounded-lg border border-(--accent-primary-border) bg-(--accent-primary-soft) px-4 py-3 text-sm text-(--accent-primary-hover)">
          {success}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-(--border) bg-(--surface) p-5 lg:col-span-7">
          <h2 className="text-base font-semibold text-(--foreground)">
            Active Members ({members.length})
          </h2>
          <div className="mt-4 space-y-2.5">
            {members.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-(--border) bg-(--background) px-3.5 py-2.5"
              >
                <div>
                  <p className="text-sm font-medium text-(--foreground)">{m.fullName}</p>
                  <p className="text-xs text-(--foreground-subtle)">{m.email}</p>
                </div>
                {canManageTeam ? (
                  <select
                    aria-label={`Role for ${m.fullName}`}
                    value={m.role}
                    onChange={(e) => void handleRoleChange(m.id, e.target.value as OrgRole)}
                    className="rounded-lg border border-(--border-strong) bg-(--surface) px-2.5 py-1.5 font-mono text-xs"
                  >
                    {ORG_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="rounded bg-(--surface) px-2.5 py-1 font-mono text-xs font-medium ring-1 ring-zinc-200">
                    {m.role}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-(--border) bg-(--surface) p-5 lg:col-span-5">
          <h2 className="text-base font-semibold text-(--foreground)">Invite Teammate</h2>
          {canManageTeam ? (
            <form onSubmit={handleInvite} className="mt-4 space-y-3">
              <input
                type="email"
                required
                placeholder="teammate@brand.in"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
              <select
                value={inviteRole}
                onChange={(e) =>
                  setInviteRole(e.target.value as Exclude<OrgRole, "OWNER">)
                }
                className="w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm"
              >
                {INVITABLE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="w-full rounded-lg bg-(--accent-primary) px-4 py-2 text-sm font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
              >
                Send Invitation
              </button>
            </form>
          ) : (
            <p className="mt-3 text-sm text-(--foreground-muted)">
              Only Owners and Admins can invite teammates or change roles.
            </p>
          )}

          {devToken && (
            <div className="mt-4 rounded-lg border border-amber-500/30 bg-(--warning-soft) p-3 text-xs text-amber-400">
              <p className="font-semibold">Dev Preview Invitation Token:</p>
              <code className="mt-1 block break-all font-mono">{devToken}</code>
            </div>
          )}

          {invitations.length > 0 && (
            <div className="mt-5 border-t border-(--border) pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-(--foreground-subtle)">
                Recent Invitations
              </h3>
              <ul className="mt-2 space-y-1.5 text-xs text-(--foreground-muted)">
                {invitations.slice(0, 6).map((inv) => (
                  <li key={inv.id} className="flex justify-between">
                    <span>
                      {inv.email} ({inv.role})
                    </span>
                    <span className="font-mono font-medium">{inv.status}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
