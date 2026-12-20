import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { toast } from 'sonner';

/**
 * The create flow end to end, as the user drives it: New key → OTP → label →
 * Create → the one-time secret.
 *
 * What it guards is that the secret is revealed in a dialog that outlives
 * everything except the user's own acknowledgement, and that a second key
 * cannot be created on the strength of the first one's OTP.
 */

const SECRET = 'b7f4c1e9a2d8036f5b1c4e7a9d2f6083b5c1e4a7d9f2063b';
const AKID = 'GK31c5b1f2a9d4e7c0';

const h = vi.hoisted(() => ({
  requestOTP: vi.fn(async () => ({ otpId: 'otp1' })),
  authWithOTP: vi.fn(async () => ({})),
  // The key list as the server would report it; the POST appends to it.
  items: [] as Array<Record<string, unknown>>,
  listFails: false,
  posts: 0,
}));

vi.mock('@/lib/pocketbase', () => ({
  default: {
    authStore: { token: 't' },
    collection: () => ({
      requestOTP: h.requestOTP,
      authWithOTP: h.authWithOTP,
    }),
  },
}));

vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'a@example.com' },
    isLoading: false,
    isAuthenticated: true,
  }),
}));

vi.mock('@/lib/api-client', () => ({
  api: vi.fn(
    async (
      path: string,
      opts?: { method?: string; body?: { name: string } }
    ) => {
      if (path === '/next-api/config/features')
        return { nodeClaims: false, assetClaims: false };
      if (path === '/next-api/garage/keys' && opts?.method === 'POST') {
        h.posts++;
        h.items = [
          ...h.items,
          {
            id: `rec${h.posts}`,
            name: opts.body?.name,
            garage_key_id: AKID,
            expired: false,
          },
        ];
        return { record: {}, garage_key_id: AKID, secret_access_key: SECRET };
      }
      if (path === '/next-api/garage/keys') {
        if (h.listFails) throw new Error('list is down');
        return { items: h.items };
      }
      throw new Error(`unexpected request: ${path}`);
    }
  ),
}));

import KeysPage from './page';

async function passOtp() {
  const otp = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>(
      'input[data-input-otp]'
    );
    if (!el || el.disabled) throw new Error('OTP input not ready');
    return el;
  });
  fireEvent.change(otp, { target: { value: '123456' } });
}

async function createKey(label: string) {
  fireEvent.click(await screen.findByRole('button', { name: /new key/i }));
  await passOtp();
  fireEvent.change(await screen.findByLabelText('Label'), {
    target: { value: label },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
}

/** The reveal, once the create dialog it replaces has gone. */
async function secretDialog() {
  return waitFor(() => {
    const dialogs = screen.getAllByRole('dialog');
    const found = dialogs.find((d) => d.textContent?.includes(SECRET));
    if (!found) throw new Error('secret dialog not shown');
    return found;
  });
}

beforeEach(() => {
  h.items = [];
  h.listFails = false;
  h.posts = 0;
  h.requestOTP.mockClear();
  h.authWithOTP.mockClear();
});

describe('/dashboard/keys — creating a key', () => {
  it('reveals the secret in a dialog, with the access key id', async () => {
    render(<KeysPage />);
    await createKey('laptop-2026');

    const dialog = await secretDialog();
    expect(dialog).toHaveTextContent(AKID);
    expect(dialog).toHaveTextContent('laptop-2026');
    expect(
      within(dialog).getByRole('button', { name: /i've saved it/i })
    ).toBeInTheDocument();
  });

  it('keeps the secret up until it is acknowledged, then drops it entirely', async () => {
    render(<KeysPage />);
    await createKey('laptop-2026');
    const dialog = await secretDialog();

    // The new key's row has arrived underneath — the click that used to lose
    // the secret. The reveal must not care, and Escape must not close it.
    await screen.findByText('laptop-2026', { selector: 'td' });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent(SECRET);

    fireEvent.click(
      within(dialog).getByRole('button', { name: /i've saved it/i })
    );
    await waitFor(() =>
      expect(document.body.textContent).not.toContain(SECRET)
    );
    // The key itself is still listed.
    expect(
      screen.getByText('laptop-2026', { selector: 'td' })
    ).toBeInTheDocument();
  });

  it('demands a fresh OTP for a second key', async () => {
    render(<KeysPage />);
    await createKey('first');
    const dialog = await secretDialog();
    fireEvent.click(
      within(dialog).getByRole('button', { name: /i've saved it/i })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: /new key/i }));
    expect(await screen.findByText('Verify your identity')).toBeInTheDocument();
    // The create form is NOT reachable on the first key's verification.
    expect(screen.queryByLabelText('Label')).toBeNull();
    await waitFor(() => expect(h.requestOTP).toHaveBeenCalledTimes(2));
    expect(h.posts).toBe(1);
  });

  it('still reveals the secret when the list reload fails, and does not call it a failed create', async () => {
    render(<KeysPage />);
    await screen.findByText('No keys yet.');
    h.listFails = true;
    await createKey('laptop-2026');

    expect(await secretDialog()).toHaveTextContent(SECRET);
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    const message = String(vi.mocked(toast.error).mock.calls[0][0]);
    expect(message).toMatch(/key created/i);
    expect(message).not.toMatch(/create failed|list is down/i);
  });

  it('shows no secret when the create itself fails', async () => {
    const { api } = await import('@/lib/api-client');
    render(<KeysPage />);
    await screen.findByText('No keys yet.');
    vi.mocked(api).mockImplementationOnce(async () => {
      throw new Error('Garage said no');
    });
    await createKey('laptop-2026');

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Garage said no')
    );
    expect(document.body.textContent).not.toContain(SECRET);
    // The form stays open so the label is not lost.
    expect(screen.getByLabelText('Label')).toBeInTheDocument();
  });
});
