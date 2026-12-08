import {MemberRole, Project, TaskItem} from '../types/projectos';

export interface CalendarEventItem {
  id: string;
  summary: string;
  description?: string;
  start?: {date?: string; dateTime?: string};
  end?: {date?: string; dateTime?: string};
  htmlLink?: string;
}

export interface DriveBackupFile {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
}

async function googleFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });
  if (!response.ok) {
    const errText = await response.text().catch(() => response.statusText);
    throw new Error(`Google API error (${response.status}): ${errText}`);
  }
  if (response.status === 204) {
    return {} as T;
  }
  return (await response.json()) as T;
}

// --- Google Calendar v3 ---

export async function listUpcomingCalendarEvents(
  accessToken: string,
  maxResults = 25
): Promise<CalendarEventItem[]> {
  const nowIso = new Date(Date.now() - 7 * 86400_000).toISOString();
  const params = new URLSearchParams({
    timeMin: nowIso,
    maxResults: String(maxResults),
    singleEvents: 'true',
    orderBy: 'startTime',
  });
  const data = await googleFetch<{items?: CalendarEventItem[]}>(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
    accessToken
  );
  return data.items || [];
}

export async function upsertTaskCalendarEvent(
  accessToken: string,
  task: TaskItem,
  projectName: string
): Promise<CalendarEventItem> {
  const datePart = task.dueDate ? task.dueDate.slice(0, 10) : new Date().toISOString().slice(0, 10);
  const nextDay = new Date(`${datePart}T00:00:00Z`);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const endPart = nextDay.toISOString().slice(0, 10);

  const payload = {
    summary: `[${projectName}] ${task.title}`,
    description: `${task.description || 'ProjectOS task deadline'}\nPriority: ${task.priority} · Status: ${task.status}\nTask ID: ${task.id}`,
    start: {date: datePart},
    end: {date: endPart},
  };

  if (task.calendarEventId) {
    return googleFetch<CalendarEventItem>(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(task.calendarEventId)}`,
      accessToken,
      {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      }
    );
  }

  return googleFetch<CalendarEventItem>(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    accessToken,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload),
    }
  );
}

// --- Google Sheets v4 ---

export async function createProjectOSSpreadsheet(
  accessToken: string,
  title: string,
  tasks: TaskItem[],
  projects: Project[]
): Promise<{spreadsheetId: string; spreadsheetUrl: string}> {
  const created = await googleFetch<{spreadsheetId: string; spreadsheetUrl: string; sheets: Array<{properties: {title: string}}>}>(
    'https://sheets.googleapis.com/v4/spreadsheets',
    accessToken,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        properties: {title},
        sheets: [{properties: {title: 'Tasks'}}, {properties: {title: 'Projects'}}],
      }),
    }
  );

  const projectMap = new Map(projects.map((p) => [p.id, p.name]));
  const taskRows = [
    ['Task ID', 'Project', 'Title', 'Status', 'Priority', 'Due Date', 'Assignee'],
    ...tasks.map((t) => [
      t.id,
      projectMap.get(t.projectId) || t.projectId,
      t.title,
      t.status,
      t.priority,
      t.dueDate || '',
      t.assignee || '',
    ]),
  ];

  const projectRows = [
    ['Project ID', 'Name', 'Type', 'Status', 'Visibility', 'Next Step'],
    ...projects.map((p) => [p.id, p.name, p.type, p.status, p.visibility, p.nextStep]),
  ];

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${created.spreadsheetId}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          {range: 'Tasks!A1', values: taskRows},
          {range: 'Projects!A1', values: projectRows},
        ],
      }),
    }
  );

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl: created.spreadsheetUrl,
  };
}

export async function syncTasksWithSheet(
  accessToken: string,
  spreadsheetId: string,
  tasks: TaskItem[],
  projects: Project[]
): Promise<{firstSheetTitle: string; importedRows: string[][]}> {
  // Fetch metadata first to discover actual tab name (never hardcode Sheet1)
  const meta = await googleFetch<{sheets: Array<{properties: {title: string}}>}>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
    accessToken
  );
  const firstSheetTitle = meta.sheets?.[0]?.properties?.title || 'Tasks';

  const existingValues = await googleFetch<{values?: string[][]}>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(firstSheetTitle)}!A1:G200`,
    accessToken
  );

  const projectMap = new Map(projects.map((p) => [p.id, p.name]));
  const rows = [
    ['Task ID', 'Project', 'Title', 'Status', 'Priority', 'Due Date', 'Assignee'],
    ...tasks.map((t) => [
      t.id,
      projectMap.get(t.projectId) || t.projectId,
      t.title,
      t.status,
      t.priority,
      t.dueDate || '',
      t.assignee || '',
    ]),
  ];

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(firstSheetTitle)}!A1:G${rows.length}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({values: rows}),
    }
  );

  return {
    firstSheetTitle,
    importedRows: existingValues.values || [],
  };
}

// --- Google Drive v3 (drive.file scope: app-created files only) ---

export async function uploadDriveBackup(
  accessToken: string,
  backupPayload: unknown,
  filename: string
): Promise<DriveBackupFile> {
  const metadata = {
    name: filename,
    mimeType: 'application/json',
  };
  const boundary = `projectos_${Date.now()}`;
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${JSON.stringify(backupPayload, null, 2)}\r\n` +
    `--${boundary}--`;

  return googleFetch<DriveBackupFile>(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size',
    accessToken,
    {
      method: 'POST',
      headers: {'Content-Type': `multipart/related; boundary=${boundary}`},
      body,
    }
  );
}

export async function listDriveBackups(accessToken: string): Promise<DriveBackupFile[]> {
  const params = new URLSearchParams({
    q: "name contains 'ProjectOS-Backup-' and trashed = false",
    orderBy: 'modifiedTime desc',
    pageSize: '15',
    fields: 'files(id,name,modifiedTime,size)',
  });
  const data = await googleFetch<{files?: DriveBackupFile[]}>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  return data.files || [];
}

export async function downloadDriveBackup(accessToken: string, fileId: string): Promise<unknown> {
  return googleFetch<unknown>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    accessToken
  );
}

export async function deleteDriveBackup(accessToken: string, fileId: string): Promise<void> {
  await googleFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    accessToken,
    {method: 'DELETE'}
  );
}

// --- Gmail v1 (explicit user-confirmed invite delivery) ---

function encodeBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendProjectInviteEmail(
  accessToken: string,
  params: {
    toEmail: string;
    projectName: string;
    role: MemberRole;
    inviteUrl: string;
    senderEmail: string;
  }
): Promise<void> {
  const subject = `ProjectOS Access Invite: ${params.projectName} (${params.role})`;
  const bodyText = [
    `You have been granted ${params.role.toUpperCase()} access to "${params.projectName}" in ProjectOS.`,
    '',
    `Open your invite link to join:`,
    params.inviteUrl,
    '',
    `Sign in with ${params.toEmail} to activate your role.`,
  ].join('\n');

  const rawEmail = [
    `From: ${params.senderEmail}`,
    `To: ${params.toEmail}`,
    `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(subject)))}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    bodyText,
  ].join('\r\n');

  await googleFetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', accessToken, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({raw: encodeBase64Url(rawEmail)}),
  });
}
