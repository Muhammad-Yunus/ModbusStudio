import { fetchJson } from './apiClient';
import type { AppSettings, ConnectionProfile, RegisterItem } from './modbusTypes';

export interface BootstrapResponse {
  ok: boolean;
  settings: AppSettings;
  darkMode: boolean;
  profiles: ConnectionProfile[];
  registerCounts: Record<string, number>;
}

export async function fetchBootstrapState(): Promise<BootstrapResponse> {
  return await fetchJson<BootstrapResponse>(
    '/api/storage/bootstrap',
    { method: 'GET' },
    { retryOnGatewayHtml: true }
  );
}

export async function saveSettingsToBackend(
  patch: Partial<AppSettings> & { darkMode?: boolean; applyToProfiles?: boolean }
): Promise<{ settings: AppSettings; darkMode: boolean; profiles: ConnectionProfile[] }> {
  const data = await fetchJson<{
    ok: boolean;
    settings: AppSettings;
    darkMode: boolean;
    profiles: ConnectionProfile[];
    error?: string;
  }>('/api/storage/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!data.ok) {
    throw new Error(data.error || 'Failed to save settings to backend database.');
  }
  return {
    settings: data.settings,
    darkMode: data.darkMode,
    profiles: Array.isArray(data.profiles) ? data.profiles : [],
  };
}

export async function upsertProfileToBackend(
  profile: ConnectionProfile
): Promise<ConnectionProfile> {
  const data = await fetchJson<{
    ok: boolean;
    profile: ConnectionProfile;
    error?: string;
  }>(`/api/storage/profiles/${encodeURIComponent(profile.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  if (!data.ok) {
    throw new Error(data.error || 'Failed to save profile to backend database.');
  }
  return data.profile;
}

export async function deleteProfileFromBackend(profileId: string): Promise<boolean> {
  const data = await fetchJson<{
    ok: boolean;
    deleted: boolean;
    error?: string;
  }>(`/api/storage/profiles/${encodeURIComponent(profileId)}`, {
    method: 'DELETE',
  });
  if (!data.ok) {
    throw new Error(data.error || 'Failed to delete profile from backend database.');
  }
  return data.deleted;
}

export async function fetchProfileRegistersFromBackend(
  profileId: string
): Promise<RegisterItem[]> {
  const data = await fetchJson<{
    ok: boolean;
    registers: RegisterItem[];
    error?: string;
  }>(
    `/api/storage/profiles/${encodeURIComponent(profileId)}/registers`,
    { method: 'GET' },
    { retryOnGatewayHtml: true }
  );
  if (!data.ok) {
    throw new Error(data.error || 'Failed to load profile registers from backend database.');
  }
  return Array.isArray(data.registers) ? data.registers : [];
}

export async function saveProfileRegistersToBackend(
  profileId: string,
  registers: RegisterItem[]
): Promise<number> {
  // Strip live telemetry samples/values before sending configuration metadata to SQLite
  const payload = registers.map((r) => ({
    id: r.id,
    table: r.table,
    address: r.address,
    name: r.name,
    description: r.description,
    unit: r.unit,
    scale: r.scale,
    format: r.format,
    access: r.access,
    min: r.min,
    max: r.max,
    autoMapped: r.autoMapped,
    aliases: r.aliases,
  }));

  const data = await fetchJson<{
    ok: boolean;
    savedCount: number;
    error?: string;
  }>(`/api/storage/profiles/${encodeURIComponent(profileId)}/registers`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ registers: payload }),
  });
  if (!data.ok) {
    throw new Error(data.error || 'Failed to save register map to backend database.');
  }
  return data.savedCount;
}
