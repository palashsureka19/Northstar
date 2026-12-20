import { useId, useRef, useState } from "react";
import { BookOpen, Download, Link2, Share2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isHosted } from "../hosting";
import { workspaceLimits } from "./workspace-limits";
import { downloadSummary, type ShareReport } from "./share-summary";

type Props = {
  workspace: keyof typeof workspaceLimits;
  title: string;
  href: string;
  report?: ShareReport;
};
const nativePopover = "popover" in HTMLElement.prototype;

export default function WorkspaceActions({
  workspace,
  title,
  href,
  report,
}: Props) {
  const guideId = useId();
  const shareId = useId();
  const guideDialog = useRef<HTMLDialogElement>(null);
  const shareDialog = useRef<HTMLDialogElement>(null);
  const urlField = useRef<HTMLInputElement>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const guide = workspaceLimits[workspace];

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(href);
      setCopyStatus("Link copied.");
    } catch {
      urlField.current?.focus();
      urlField.current?.select();
      setCopyStatus(
        "Clipboard unavailable. The link is selected; copy it manually.",
      );
    }
  }

  return (
    <>
      <button
        className="topbar-tool"
        type="button"
        aria-label="Method & limits"
        title="Method & limits"
        popoverTarget={nativePopover ? guideId : undefined}
        onClick={
          nativePopover ? undefined : () => guideDialog.current?.showModal()
        }
      >
        <BookOpen size={16} aria-hidden="true" />
        <span>Method &amp; limits</span>
      </button>
      <dialog
        className="workspace-popover"
        id={guideId}
        ref={guideDialog}
        popover={nativePopover ? "auto" : undefined}
        aria-labelledby={`${guideId}-title`}
      >
        <section aria-labelledby={`${guideId}-title`}>
          <div className="workspace-popover-heading">
            <h2 id={`${guideId}-title`}>Method &amp; limits</h2>
            {!nativePopover && (
              <button
                type="button"
                aria-label="Close guide"
                onClick={() => guideDialog.current?.close()}
              >
                <X size={17} />
              </button>
            )}
          </div>
          <p className="workspace-guide-name">{title}</p>
          <p>{guide.method}</p>
          <ul>
            {guide.limits.map((limit) => (
              <li key={limit}>{limit}</li>
            ))}
          </ul>
        </section>
      </dialog>
      <button
        className="topbar-tool"
        type="button"
        aria-label="Share workspace"
        title="Share workspace"
        popoverTarget={nativePopover ? shareId : undefined}
        onClick={() => {
          setCopyStatus("");
          if (!nativePopover) shareDialog.current?.showModal();
        }}
      >
        <Share2 size={16} aria-hidden="true" />
        <span>Share</span>
      </button>
      <dialog
        className="workspace-popover"
        id={shareId}
        ref={shareDialog}
        popover={nativePopover ? "auto" : undefined}
        aria-labelledby={`${shareId}-title`}
      >
        <section aria-labelledby={`${shareId}-title`}>
          <div className="workspace-popover-heading">
            <h2 id={`${shareId}-title`}>Share workspace</h2>
            {!nativePopover && (
              <button
                type="button"
                aria-label="Close share panel"
                onClick={() => shareDialog.current?.close()}
              >
                <X size={17} />
              </button>
            )}
          </div>
          <p>
            This link opens {title} without your inputs or results.
            {!isHosted && " It only works on this computer."}
          </p>
          <Label className="sr-only" htmlFor={`${shareId}-url`}>
            {isHosted ? "Workspace link" : "Local workspace link"}
          </Label>
          <Input
            className="workspace-share-url"
            id={`${shareId}-url`}
            ref={urlField}
            value={href}
            readOnly
          />
          <div className="workspace-share-actions">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void copyLink()}
            >
              <Link2 size={14} aria-hidden="true" />
              Copy link
            </Button>
            {report && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => downloadSummary(workspace, title, guide, report)}
              >
                <Download size={14} aria-hidden="true" />
                Download result summary
              </Button>
            )}
          </div>
          <p role="status">{copyStatus && <span>{copyStatus}</span>}</p>
          {report && (
            <p>
              Send the text file to share these results and their limits. No raw
              CSV or trade ledger is included.
            </p>
          )}
        </section>
      </dialog>
    </>
  );
}
