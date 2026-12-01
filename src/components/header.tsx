import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Compass01Icon, GhostIcon, Moon02Icon, Share08Icon, Sun03Icon } from "@hugeicons/core-free-icons";
import { Pick } from "@/components/pick";
import { Button } from "@/components/ui/button";
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { useSaved } from "@/lib/saved";

type Props = {
  title: string;
  incognito: boolean;
  setIncognito: (value: boolean) => void;
  empty: boolean;
  onNew: () => void;
  onShare: (format: string) => void;
};

const formats = [
  { value: "md", label: "Markdown" },
  { value: "html", label: "HTML page" },
];

// Identifies the workspace and first-run screen.
export function Mark() {
  return (
    <span translate="no" className="inline-flex w-fit items-center gap-2.5 text-base font-semibold tracking-tight">
      <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
        <HugeiconsIcon icon={Compass01Icon} size={18} aria-hidden="true" />
      </span>
      Locus
    </span>
  );
}

// Shows the current chat and its workspace controls.
export function Header({ title, incognito, setIncognito, empty, onNew, onShare }: Props) {
  const [dark, setDark] = useSaved<boolean>("darkMode", true);
  const { open, mobile } = useSidebar();

  // Applies and saves the theme.
  function toggle() {
    document.documentElement.classList.toggle("dark", !dark);
    setDark(!dark);
  }

  return (
    <header className="flex min-h-14 shrink-0 items-center gap-2.5 border-b px-3 sm:px-4">
      <div className="flex items-center gap-1">
        <SidebarTrigger />
        {(!open || mobile) && (
          <Button variant="ghost" size="icon-sm" aria-label="New chat" title="New chat" onClick={onNew}>
            <HugeiconsIcon icon={Add01Icon} />
          </Button>
        )}
      </div>
      <span className="min-w-0 truncate text-sm font-medium" title={title}>{title}</span>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {empty ? (
          <Button variant={incognito ? "secondary" : "ghost"} size="icon-lg" aria-label="Incognito" aria-pressed={incognito} title={incognito ? "Turn off incognito" : "Start an incognito chat"} onClick={() => setIncognito(!incognito)}>
            <HugeiconsIcon icon={GhostIcon} />
          </Button>
        ) : (
          <Pick label="Share chat" compact items={formats} value="" onChange={onShare}>
            <HugeiconsIcon icon={Share08Icon} />
          </Pick>
        )}
        <Button variant="ghost" size="icon-lg" aria-label={dark ? "Light mode" : "Dark mode"} title={dark ? "Light mode" : "Dark mode"} onClick={toggle}>
          <HugeiconsIcon icon={dark ? Sun03Icon : Moon02Icon} />
        </Button>
      </div>
    </header>
  );
}
