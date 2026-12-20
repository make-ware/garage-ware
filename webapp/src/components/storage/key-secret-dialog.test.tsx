import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { KeySecretDialog, type RevealedKeySecret } from './key-secret-dialog';

/**
 * The secret is shown once and cannot be read back, so the property under test
 * is that this dialog has exactly one exit. Every dismissal Radix offers by
 * default is asserted to be inert.
 *
 * That an Escape or an outside press dispatched here really does reach Radix in
 * this DOM is established by the control case in
 * `components/auth/otp-gated-dialog.test.tsx`, where the same events close an
 * ordinary dialog.
 */

const SECRET: RevealedKeySecret = {
  garage_key_id: 'GK31c5b1f2a9d4e7c0',
  secret_access_key: 'b7f4c1e9a2d8036f5b1c4e7a9d2f6083b5c1e4a7d9f2063b',
  name: 'laptop-2026',
};

const realClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, 'clipboard', {
    value,
    configurable: true,
  });
}

afterEach(() => {
  if (realClipboard)
    Object.defineProperty(navigator, 'clipboard', realClipboard);
  else delete (navigator as unknown as Record<string, unknown>).clipboard;
});

describe('KeySecretDialog', () => {
  it('renders nothing when there is no secret', () => {
    render(<KeySecretDialog secret={null} onAcknowledge={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the access key id and the secret inside a dialog', () => {
    render(<KeySecretDialog secret={SECRET} onAcknowledge={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(SECRET.garage_key_id);
    expect(dialog).toHaveTextContent(SECRET.secret_access_key);
    expect(dialog).toHaveTextContent(SECRET.name);
  });

  it('offers no close button — only the acknowledgement', () => {
    render(<KeySecretDialog secret={SECRET} onAcknowledge={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /close/i })).toBeNull();
    expect(
      screen.getByRole('button', { name: /i've saved it/i })
    ).toBeInTheDocument();
  });

  it('stays open on Escape', () => {
    const onAcknowledge = vi.fn();
    render(<KeySecretDialog secret={SECRET} onAcknowledge={onAcknowledge} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByRole('dialog')).toHaveTextContent(
      SECRET.secret_access_key
    );
    expect(onAcknowledge).not.toHaveBeenCalled();
  });

  it('stays open on a press outside it', async () => {
    const onAcknowledge = vi.fn();
    render(<KeySecretDialog secret={SECRET} onAcknowledge={onAcknowledge} />);
    // Radix arms its outside-press listener on a zero timeout after mount.
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(screen.getByRole('dialog')).toHaveTextContent(
      SECRET.secret_access_key
    );
    expect(onAcknowledge).not.toHaveBeenCalled();
  });

  it('leaves through the acknowledge button, and takes the secret out of the DOM', () => {
    const onAcknowledge = vi.fn();
    const view = render(
      <KeySecretDialog secret={SECRET} onAcknowledge={onAcknowledge} />
    );
    fireEvent.click(screen.getByRole('button', { name: /i've saved it/i }));
    expect(onAcknowledge).toHaveBeenCalledTimes(1);

    // The caller drops it from state; nothing may linger for an exit animation.
    view.rerender(
      <KeySecretDialog secret={null} onAcknowledge={onAcknowledge} />
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.textContent).not.toContain(SECRET.secret_access_key);
  });

  it('copies the secret to the clipboard', async () => {
    const writeText = vi.fn(async () => {});
    setClipboard({ writeText });
    render(<KeySecretDialog secret={SECRET} onAcknowledge={vi.fn()} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy secret access key' })
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Copied'));
    expect(writeText).toHaveBeenCalledWith(SECRET.secret_access_key);
  });

  it('says so when the clipboard is unavailable (plain-HTTP origin)', async () => {
    // Outside a secure context `navigator.clipboard` is undefined, which used
    // to throw inside the click handler and look like a successful copy.
    setClipboard(undefined);
    render(<KeySecretDialog secret={SECRET} onAcknowledge={vi.fn()} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy secret access key' })
    );
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(toast.success).not.toHaveBeenCalled();
    // …and the dialog is still there to copy from by hand.
    expect(screen.getByRole('dialog')).toHaveTextContent(
      SECRET.secret_access_key
    );
  });
});
