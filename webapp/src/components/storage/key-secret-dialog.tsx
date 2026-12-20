'use client';

import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface RevealedKeySecret {
  garage_key_id: string;
  secret_access_key: string;
  name: string;
}

interface KeySecretDialogProps {
  /** The freshly created key, or null when there is nothing to reveal. */
  secret: RevealedKeySecret | null;
  /** The user's statement that they have stored it. The only way out. */
  onAcknowledge: () => void;
}

/**
 * The one-time reveal of a new access key's secret.
 *
 * Garage hands the secret back exactly once, on create, and nothing in this
 * app can read it again — so losing this view costs the user the key. It used
 * to be an inline banner above the key list, which any navigation discarded:
 * most easily a click on the new key's own row, which sat directly beneath it
 * and is a link. A modal puts the rest of the page out of reach until the
 * secret has been dealt with.
 *
 * **There is deliberately no `onOpenChange`.** `open` is controlled, so with no
 * handler Radix has nothing to call: Escape, an overlay click and focus leaving
 * the dialog all become no-ops, and the close X is not rendered. The single
 * exit is the acknowledge button.
 *
 * It renders nothing at all once `secret` is null, rather than closing through
 * Radix's exit animation, so the secret leaves the DOM in the same commit that
 * drops it from state.
 *
 * What this does not survive: a page reload, or the session ending underneath
 * it. The secret lives only in the caller's React state on purpose — it must
 * never be persisted — so those still lose it.
 */
export function KeySecretDialog({
  secret,
  onAcknowledge,
}: KeySecretDialogProps) {
  if (!secret) return null;

  return (
    <Dialog open>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Save this secret now</DialogTitle>
          <DialogDescription>
            This is the only time the secret for{' '}
            <span className="font-medium text-foreground">
              {secret.name || 'this key'}
            </span>{' '}
            is shown. It is not stored, and nothing on this site can show it to
            you again.
          </DialogDescription>
        </DialogHeader>
        <dl className="space-y-3 text-sm">
          <SecretRow label="Access key ID" value={secret.garage_key_id} />
          <SecretRow
            label="Secret access key"
            value={secret.secret_access_key}
          />
        </dl>
        <DialogFooter>
          <Button onClick={onAcknowledge}>I&apos;ve saved it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SecretRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="flex items-start gap-2">
        {/* select-all: one click selects the whole value, which is the manual
            fallback when the clipboard API is unavailable. */}
        <code className="min-w-0 flex-1 rounded-md border bg-muted px-2 py-1.5 font-mono text-xs break-all select-all">
          {value}
        </code>
        <CopyButton label={label} text={value} />
      </dd>
    </div>
  );
}

function CopyButton({ label, text }: { label: string; text: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-8 shrink-0 px-2"
      aria-label={`Copy ${label.toLowerCase()}`}
      onClick={async () => {
        // `navigator.clipboard` is undefined outside a secure context, and a
        // self-hosted console served over plain HTTP is exactly that. A copy
        // that silently did nothing is the worst outcome on this dialog, so
        // the failure says what to do instead.
        try {
          await navigator.clipboard.writeText(text);
          toast.success('Copied');
        } catch {
          toast.error('Could not copy — select the text and copy it manually');
        }
      }}
    >
      <Copy className="h-3 w-3" />
    </Button>
  );
}
