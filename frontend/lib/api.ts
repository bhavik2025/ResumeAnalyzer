import { fetchAuthSession } from 'aws-amplify/auth';

const API_URL = process.env.NEXT_PUBLIC_API_URL!;

async function getAuthToken(): Promise<string> {
  const session = await fetchAuthSession();
  const token = session.tokens?.idToken?.toString();
  if (!token) throw new Error('Not authenticated');
  return token;
}

async function authFetch(path: string, init: RequestInit = {}) {
  const token = await getAuthToken();
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: token,
      ...init.headers,
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? 'Request failed');
  }
  return res.json();
}

// ─── Public API ───────────────────────────────────────────────────────────────

export interface UploadUrlResponse {
  uploadUrl: string;
  s3Key: string;
  analysisId: string;
}

export async function getUploadUrl(fileName: string): Promise<UploadUrlResponse> {
  return authFetch('/upload-url', {
    method: 'POST',
    body: JSON.stringify({ fileName }),
  });
}

export async function uploadFileToS3(uploadUrl: string, file: File): Promise<void> {
  const res = await fetch(uploadUrl, {
    method: 'PUT',
    body: file,
    headers: { 'Content-Type': 'application/pdf' },
  });
  if (!res.ok) throw new Error('S3 upload failed');
}

export interface Analysis {
  userId: string;
  analysisId: string;
  fileName: string;
  s3Key: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  score?: number;
  level?: 'junior' | 'mid' | 'senior';
  skills?: string[];
  gaps?: string[];
  strengths?: string[];
  improvements?: string[];
  summary?: string;
  createdAt: string;
  completedAt?: string;
}

export async function getAnalysis(analysisId: string): Promise<Analysis> {
  return authFetch(`/analyses/${analysisId}`);
}

export async function listAnalyses(): Promise<{ analyses: Analysis[] }> {
  return authFetch('/analyses');
}

/** Polls until status is 'completed' or 'failed', or timeout (2 min) */
export async function pollAnalysis(
  analysisId: string,
  onUpdate?: (a: Analysis) => void,
  intervalMs = 2000,
  timeoutMs = 120_000
): Promise<Analysis> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const analysis = await getAnalysis(analysisId);
    onUpdate?.(analysis);
    if (analysis.status === 'completed' || analysis.status === 'failed') {
      return analysis;
    }
    await new Promise(r => setTimeout(r, intervalMs));
  }
  throw new Error('Analysis timed out');
}
