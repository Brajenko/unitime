import type { AvailabilityWindow, Connection, GridResponse, GridSettings, Meeting, ProviderInfo, Team, UnverifiedAvailability, User } from "./types";
import { BROWSER_TZ } from "./tz";

export class UnauthorizedError extends Error {}

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export class UnverifiedAvailabilityError extends Error {
  constructor(message: string, public readonly members: UnverifiedAvailability[]) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    const detail = await readDetail(response);
    if (response.status === 409 && detail.code === "availability_unverified") {
      throw new UnverifiedAvailabilityError(detail.message, detail.unverified ?? []);
    }
    if (response.status === 401 && !path.startsWith("/api/auth/")) {
      throw new UnauthorizedError(detail.message);
    }
    throw new ApiError(detail.message, response.status);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

export function fetchGrid(settings: GridSettings, teamId: string | null = null, signal?: AbortSignal): Promise<GridResponse> {
  const query = new URLSearchParams({
    date_from: settings.dateFrom,
    date_to: settings.dateTo,
    step_minutes: String(settings.stepMinutes),
    slot_minutes: String(settings.slotMinutes),
    time_from: settings.timeFrom,
    time_to: settings.timeTo,
    tz: BROWSER_TZ,
  });
  if (teamId) {
    query.set("team_id", teamId);
  }
  return request(`/api/grid?${query.toString()}`, { signal });
}

export function fetchConnections(signal?: AbortSignal): Promise<Connection[]> {
  return request("/api/connections", { signal });
}

export function fetchConnection(id: string): Promise<Connection> {
  return request(`/api/connections/${id}`);
}

export function fetchProviders(): Promise<ProviderInfo[]> {
  return request("/api/providers");
}

export function connectWithPassword(email: string, appPassword: string, provider: "apple" | "yandex"): Promise<Connection> {
  return request(provider === "apple" ? "/api/connections/apple" : "/api/connections/yandex/password", {
    method: "POST",
    body: JSON.stringify({ email, app_password: appPassword }),
  });
}

export function selectCollections(connectionId: string, selectedIds: string[]): Promise<Connection> {
  return request(`/api/connections/${connectionId}/collections`, {
    method: "PATCH",
    body: JSON.stringify({ selected_ids: selectedIds }),
  });
}

export function deleteConnection(connectionId: string): Promise<void> {
  return request(`/api/connections/${connectionId}`, { method: "DELETE" });
}

export function enqueueSync(
  connectionId: string,
  dateFrom: string,
  dateTo: string,
  signal?: AbortSignal,
): Promise<{ ok: boolean; job_id: string }> {
  const query = new URLSearchParams({ date_from: dateFrom, date_to: dateTo, tz: BROWSER_TZ });
  return request(`/api/connections/${connectionId}/sync?${query}`, {
    method: "POST",
    signal,
  });
}

export function fetchSyncJob(
  connectionId: string,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ status: "queued" | "running" | "succeeded" | "failed" }> {
  return request(`/api/connections/${connectionId}/sync/${jobId}`, { signal });
}

export function fetchMe(): Promise<User> {
  return request("/api/me");
}

export function login(email: string, password: string): Promise<User> {
  return request("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
}

export function register(email: string, password: string): Promise<User> {
  return request("/api/auth/register", { method: "POST", body: JSON.stringify({ email, password }) });
}

export function logout(): Promise<void> {
  return request("/api/auth/logout", { method: "POST" });
}

export function fetchTeams(): Promise<Team[]> {
  return request("/api/teams");
}

export function createTeam(name: string): Promise<Team> {
  return request("/api/teams", { method: "POST", body: JSON.stringify({ name }) });
}

export function joinTeam(inviteToken: string): Promise<Team> {
  return request("/api/teams/join", { method: "POST", body: JSON.stringify({ invite_token: inviteToken }) });
}

export function fetchMeetings(teamId: string): Promise<Meeting[]> {
  return request(`/api/teams/${teamId}/meetings`);
}

export function createMeeting(
  teamId: string, start: string, end: string, title: string, allowIncompleteData = false,
): Promise<Meeting> {
  return request(`/api/teams/${teamId}/meetings`, {
    method: "POST",
    body: JSON.stringify({ start, end, title: title.trim() || null, allow_incomplete_data: allowIncompleteData, tz: BROWSER_TZ }),
  });
}

export function cancelMeeting(meetingId: string): Promise<void> {
  return request(`/api/meetings/${meetingId}`, { method: "DELETE" });
}

function availabilityQuery(settings: GridSettings): string {
  return new URLSearchParams({ date_from: settings.dateFrom, date_to: settings.dateTo, tz: BROWSER_TZ }).toString();
}

export function fetchAvailability(settings: GridSettings): Promise<AvailabilityWindow[]> {
  return request(`/api/me/availability?${availabilityQuery(settings)}`);
}

export function saveAvailability(settings: GridSettings, windows: AvailabilityWindow[]): Promise<AvailabilityWindow[]> {
  return request(`/api/me/availability?${availabilityQuery(settings)}`, {
    method: "PUT",
    body: JSON.stringify({ windows }),
  });
}

export function connectLink(url: string): Promise<Connection> {
  return request("/api/connections/link", { method: "POST", body: JSON.stringify({ url }) });
}

async function readDetail(response: Response): Promise<{
  message: string; code?: string; unverified?: UnverifiedAvailability[];
}> {
  try {
    const payload = await response.json();
    if (typeof payload.detail === "string") {
      return { message: payload.detail };
    }
    if (typeof payload.detail?.message === "string") {
      return payload.detail;
    }
  } catch {
    return { message: response.statusText || `HTTP ${response.status}` };
  }
  return { message: response.statusText || `HTTP ${response.status}` };
}
