import type { Metadata } from "next";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { Card, EmptyState, PageHeader, cn } from "@/components/ui";
import { SubmitButton } from "@/components/ui/client";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { notifyUsers } from "@/lib/notify";

export const metadata: Metadata = { title: "Notifications" };

async function markAllRead() {
  "use server";
  const user = await requireUser();
  await db.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
  revalidatePath("/notifications");
}

/** For a "profile correction" alert: mark it handled and let the employee know their record was updated. */
async function resolveCorrection(fd: FormData) {
  "use server";
  const user = await requireUser();
  const id = String(fd.get("id"));
  const n = await db.notification.findFirst({ where: { id, userId: user.id, organizationId: user.organizationId } });
  if (!n || n.type !== "PROFILE_CORRECTION") return;

  await db.notification.update({ where: { id }, data: { readAt: new Date() } });

  const employeeId = n.link?.match(/^\/employees\/([^/]+)/)?.[1];
  const employee = employeeId
    ? await db.employee.findFirst({ where: { id: employeeId, organizationId: user.organizationId }, select: { userId: true } })
    : null;
  if (employee?.userId) {
    await notifyUsers(user.organizationId, [employee.userId], {
      type: "CORRECTION_RESOLVED",
      title: "Your profile correction was resolved",
      body: "Your admin updated your details. Check your profile to confirm it looks right.",
      link: "/my/profile",
    });
  }
  revalidatePath("/notifications");
}

export default async function NotificationsPage() {
  const user = await requireUser();
  const items = await db.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 100 });
  const unread = items.filter((i) => !i.readAt).length;
  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={unread ? `${unread} unread` : "You're all caught up"}
        actions={unread > 0 && (
          <form action={markAllRead}><SubmitButton variant="secondary">Mark all as read</SubmitButton></form>
        )}
      />
      <Card>
        {items.length === 0 ? (
          <EmptyState title="No notifications" description="Approvals, payments and alerts will show up here." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((n) => {
              const header = (
                <div className="flex min-w-0 flex-1 gap-3">
                  <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-brand-600")} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900">{n.title}</p>
                    <p className="text-sm text-slate-600">{n.body}</p>
                    <p className="mt-1 text-xs text-slate-400">{formatDateTime(n.createdAt)}</p>
                  </div>
                </div>
              );

              if (n.type === "PROFILE_CORRECTION") {
                return (
                  <li key={n.id} className={cn("px-5 py-4", !n.readAt && "bg-brand-50/50")}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      {header}
                      <div className="flex shrink-0 items-center gap-2">
                        {n.link && (
                          <Link href={n.link} className="text-sm font-medium text-brand-600 hover:underline">
                            Edit employee
                          </Link>
                        )}
                        {n.readAt ? (
                          <span className="text-xs font-medium text-slate-400">Resolved</span>
                        ) : (
                          <form action={resolveCorrection}>
                            <input type="hidden" name="id" value={n.id} />
                            <SubmitButton variant="secondary" size="sm">Mark resolved</SubmitButton>
                          </form>
                        )}
                      </div>
                    </div>
                  </li>
                );
              }

              const body = <div className={cn("px-5 py-4", !n.readAt && "bg-brand-50/50")}>{header}</div>;
              return <li key={n.id}>{n.link ? <Link href={n.link} className="block hover:bg-slate-50">{body}</Link> : body}</li>;
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
