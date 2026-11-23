const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const firstName = (displayName: string) => displayName.trim().split(/\s+/)[0] ?? displayName;

function layout(paragraphs: string[], link: { href: string; label: string }) {
  const body = paragraphs
    .map((text) => `<p style="margin:0 0 16px">${escapeHtml(text)}</p>`)
    .join('');
  return `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:1.5;color:#1c1917;background:#fbf8f4;padding:24px">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;padding:28px">
${body}
<p style="margin:24px 0 0"><a href="${escapeHtml(link.href)}" style="background:#c8372d;color:#ffffff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:bold">${escapeHtml(link.label)}</a></p>
</div>
<p style="text-align:center;font-size:13px;color:#78716c">AggiFlow demo. You can change how we contact you in your profile.</p>
</body></html>`;
}

export function reminderEmail(input: {
  displayName: string;
  taskTitle: string;
  note: string | null;
  kind: 'task_due' | 'follow_up';
  appUrl: string;
}) {
  const subject =
    input.kind === 'follow_up' ? `Checking in: ${input.taskTitle}` : `Reminder: ${input.taskTitle}`;
  const lead =
    input.kind === 'follow_up'
      ? `Hello ${firstName(input.displayName)}, you finished "${input.taskTitle}" a little while ago. Here is the follow-up you asked for.`
      : `Hello ${firstName(input.displayName)}, this is your reminder for "${input.taskTitle}".`;
  const paragraphs = [lead, ...(input.note ? [`Your note: ${input.note}`] : [])];
  const link = { href: `${input.appUrl}/tasks`, label: 'Open my tasks' };
  return {
    subject,
    text: `${paragraphs.join('\n\n')}\n\n${link.label}: ${link.href}`,
    html: layout(paragraphs, link),
  };
}

export function reminderSms(input: { taskTitle: string; kind: 'task_due' | 'follow_up' }) {
  const prefix = input.kind === 'follow_up' ? 'AggiFlow check-in' : 'AggiFlow reminder';
  return `${prefix}: ${input.taskTitle}. Reply STOP to opt out.`;
}

/** Sent to the shared concierge inbox. Deliberately carries no member-authored content. */
export function caseCreatedEmail(input: {
  caseId: string;
  reasonLabel: string;
  priority: string;
  appUrl: string;
}) {
  const link = { href: `${input.appUrl}/concierge/cases/${input.caseId}`, label: 'Open the case' };
  const paragraphs = [
    `A new ${input.priority} priority case is waiting in the concierge queue.`,
    `Reason: ${input.reasonLabel}.`,
  ];
  return {
    subject: `New ${input.priority} case in the concierge queue`,
    text: `${paragraphs.join('\n\n')}\n\n${link.label}: ${link.href}`,
    html: layout(paragraphs, link),
  };
}

/** Sent to the assigned concierge. Like the inbox email, it leaves out what the member wrote. */
export function caseReplyEmail(input: { displayName: string; caseId: string; appUrl: string }) {
  const link = { href: `${input.appUrl}/concierge/cases/${input.caseId}`, label: 'Open the case' };
  const paragraphs = [
    `Hello ${firstName(input.displayName)}, a member has replied on a case assigned to you.`,
  ];
  return {
    subject: 'A member replied on your case',
    text: `${paragraphs.join('\n\n')}\n\n${link.label}: ${link.href}`,
    html: layout(paragraphs, link),
  };
}

export function caseUpdateEmail(input: {
  displayName: string;
  caseId: string;
  statusLabel: string;
  update: string | null;
  appUrl: string;
}) {
  const link = { href: `${input.appUrl}/help/${input.caseId}`, label: 'View your request' };
  const paragraphs = [
    `Hello ${firstName(input.displayName)}, there is an update on your help request.`,
    input.update ? `Message from your concierge: ${input.update}` : `Status: ${input.statusLabel}.`,
  ];
  return {
    subject: 'An update on your help request',
    text: `${paragraphs.join('\n\n')}\n\n${link.label}: ${link.href}`,
    html: layout(paragraphs, link),
  };
}
