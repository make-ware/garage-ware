import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

/**
 * A verification must be good for exactly one opening of the dialog.
 *
 * The regression this pins: `verified` used to be cleared only from Radix's
 * own close event, so a caller that closed the dialog by setting its state —
 * what every caller does once its action succeeds — left it true, and the next
 * opening went straight to the gated body with no OTP at all.
 */

const h = vi.hoisted(() => ({
  requestOTP: vi.fn(async () => ({ otpId: 'otp1' })),
  authWithOTP: vi.fn(async () => ({})),
}));

vi.mock('@/lib/pocketbase', () => ({
  default: {
    collection: () => ({
      requestOTP: h.requestOTP,
      authWithOTP: h.authWithOTP,
    }),
  },
}));

vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'a@example.com' } }),
}));

import { OtpGatedDialog } from './otp-gated-dialog';

/** A caller shaped like the real ones: it owns `open` and closes on success. */
function Harness({ onOpenChange }: { onOpenChange?: (o: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const change = (next: boolean) => {
    onOpenChange?.(next);
    setOpen(next);
  };
  return (
    <>
      <button onClick={() => setOpen(true)}>open</button>
      <OtpGatedDialog
        open={open}
        onOpenChange={change}
        actionLabel="do the thing"
      >
        <p>gated body</p>
        {/* Closes the way a caller's success path does: its own setState,
            never Radix's close event. */}
        <button onClick={() => setOpen(false)}>finish</button>
      </OtpGatedDialog>
    </>
  );
}

async function enterOtp() {
  const otp = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>(
      'input[data-input-otp]'
    );
    if (!el || el.disabled) throw new Error('OTP input not ready');
    return el;
  });
  fireEvent.change(otp, { target: { value: '123456' } });
}

beforeEach(() => {
  h.requestOTP.mockClear();
  h.authWithOTP.mockClear();
});

describe('OtpGatedDialog', () => {
  it('shows the OTP step first and the body only after verification', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('open'));
    expect(await screen.findByText('Verify your identity')).toBeInTheDocument();
    expect(screen.queryByText('gated body')).toBeNull();

    await enterOtp();
    expect(await screen.findByText('gated body')).toBeInTheDocument();
    expect(h.authWithOTP).toHaveBeenCalledWith('otp1', '123456');
  });

  it('asks for a fresh OTP after the caller closes it on success', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('open'));
    await enterOtp();
    fireEvent.click(await screen.findByText('finish'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByText('open'));
    expect(await screen.findByText('Verify your identity')).toBeInTheDocument();
    expect(screen.queryByText('gated body')).toBeNull();
    // A new code is actually sent — not just the old prompt redrawn.
    await waitFor(() => expect(h.requestOTP).toHaveBeenCalledTimes(2));
  });

  it('asks for a fresh OTP after a dismissal by Escape', async () => {
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText('open'));
    await enterOtp();
    await screen.findByText('gated body');

    // Control for key-secret-dialog.test.tsx as well: in this DOM an Escape
    // dispatched this way does reach Radix and does close an ordinary dialog.
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByText('open'));
    expect(await screen.findByText('Verify your identity')).toBeInTheDocument();
    expect(screen.queryByText('gated body')).toBeNull();
  });
});
