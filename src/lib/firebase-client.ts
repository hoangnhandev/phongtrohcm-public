type FirebaseCompat = {
  apps: unknown[];
  initializeApp: (config: Record<string, string>) => unknown;
  auth: (() => {
    RecaptchaVerifier?: unknown;
  }) & {
    RecaptchaVerifier: new (
      containerOrId: string | HTMLElement,
      params: { size: 'invisible' | 'normal' }
    ) => {
      verify: () => Promise<string>;
      clear: () => void;
    };
  };
};

declare global {
  interface Window {
    firebase?: FirebaseCompat;
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.addEventListener(
      'load',
      () => {
        script.dataset.loaded = '1';
        resolve();
      },
      { once: true }
    );
    script.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), {
      once: true,
    });
    document.head.appendChild(script);
  });
}

async function ensureFirebaseAuth(apiKey: string, projectId: string): Promise<FirebaseCompat> {
  await loadScript('https://www.gstatic.com/firebasejs/11.6.0/firebase-app-compat.js');
  await loadScript('https://www.gstatic.com/firebasejs/11.6.0/firebase-auth-compat.js');
  const fb = window.firebase;
  if (!fb) throw new Error('Firebase SDK không khả dụng.');
  if (!fb.apps.length) {
    fb.initializeApp({
      apiKey,
      authDomain: `${projectId}.firebaseapp.com`,
      projectId,
    });
  }
  return fb;
}

export async function sendLiveOtp(opts: {
  apiKey: string;
  projectId: string;
  phone: string;
  recaptchaContainerId: string;
}): Promise<{ sessionInfo: string }> {
  const fb = await ensureFirebaseAuth(opts.apiKey, opts.projectId);
  const container = document.getElementById(opts.recaptchaContainerId);
  if (!container) throw new Error('Thiếu vùng xác thực reCAPTCHA.');
  container.innerHTML = '';

  const verifier = new fb.auth.RecaptchaVerifier(container, { size: 'invisible' });
  try {
    const recaptchaToken = await verifier.verify();
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:sendVerificationCode?key=${encodeURIComponent(opts.apiKey)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-firebase-locale': 'vi',
        },
        body: JSON.stringify({
          phoneNumber: opts.phone,
          recaptchaToken,
        }),
      }
    );
    const data = (await res.json()) as {
      sessionInfo?: string;
      error?: { message?: string };
    };
    if (!res.ok || !data.sessionInfo) {
      throw new Error(data.error?.message ?? 'Không thể gửi mã OTP qua SMS.');
    }
    return { sessionInfo: data.sessionInfo };
  } finally {
    try {
      verifier.clear();
    } catch {
      // Ignore cleanup errors
    }
  }
}

export async function verifyLiveOtp(opts: {
  apiKey: string;
  sessionInfo: string;
  code: string;
}): Promise<{ idToken: string }> {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPhoneNumber?key=${encodeURIComponent(opts.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionInfo: opts.sessionInfo,
        code: opts.code,
      }),
    }
  );
  const data = (await res.json()) as {
    idToken?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.idToken) {
    throw new Error('Mã xác nhận không đúng hoặc đã hết hạn.');
  }
  return { idToken: data.idToken };
}
