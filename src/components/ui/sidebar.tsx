import { createContext, useContext, useEffect, useState, type ComponentProps } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { HugeiconsIcon } from "@hugeicons/react";
import { SidebarLeftIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMobile } from "@/lib/mobile";
import { cn } from "@/lib/utils";

type Context = { open: boolean; toggle: () => void; setOpen: (open: boolean) => void; dismiss: () => void; mobile: boolean };

const SidebarContext = createContext<Context | null>(null);

// Reads the sidebar state from the nearest provider
export function useSidebar() {
  const context = useContext(SidebarContext);
  if (!context) throw new Error("useSidebar must be used within a SidebarProvider.");
  return context;
}

// Holds open state for the desktop sidebar and the mobile drawer, toggled with Ctrl+B
export function SidebarProvider({ defaultOpen = true, className, ...props }: ComponentProps<"div"> & { defaultOpen?: boolean }) {
  const mobile = useMobile();
  const [desktop, setDesktop] = useState(defaultOpen);
  const [drawer, setDrawer] = useState(false);
  const open = mobile ? drawer : desktop;
  const setOpen = mobile ? setDrawer : setDesktop;
  const toggle = () => setOpen((value) => !value);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.key !== "b" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      setOpen((value) => !value);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  return (
    <SidebarContext.Provider value={{ open, toggle, setOpen, dismiss: () => setDrawer(false), mobile }}>
      <div className={cn("flex h-dvh min-h-0 w-full overflow-hidden", className)} {...props} />
    </SidebarContext.Provider>
  );
}

// Shows a panel on desktop and a drawer on mobile.
export function Sidebar({ children }: ComponentProps<"div">) {
  const { open, setOpen, mobile } = useSidebar();
  const panel = "flex flex-col bg-sidebar text-sidebar-foreground";

  if (mobile) {
    return (
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
          <Dialog.Popup className={cn(panel, "fixed inset-y-0 start-0 z-50 w-72 max-w-[calc(100%-2rem)] pb-[env(safe-area-inset-bottom)] shadow-lg transition-[transform,opacity] duration-200 ease-(--ease-out) outline-none data-ending-style:-translate-x-10 data-ending-style:opacity-0 data-starting-style:-translate-x-10 data-starting-style:opacity-0 motion-reduce:data-ending-style:translate-x-0 motion-reduce:data-starting-style:translate-x-0")}>
            <Dialog.Title className="sr-only">Chats</Dialog.Title>
            {children}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  return (
    <aside aria-label="Chat sidebar" className={cn(panel, "w-60 shrink-0 border-e border-sidebar-border", !open && "hidden")}>{children}</aside>
  );
}

// Button that opens and closes the sidebar
export function SidebarTrigger(props: ComponentProps<typeof Button>) {
  const { open, toggle } = useSidebar();
  const label = open ? "Hide sidebar" : "Show sidebar";
  return (
    <Button variant="ghost" size="icon-sm" aria-expanded={open} title={label} onClick={toggle} {...props}>
      <HugeiconsIcon icon={SidebarLeftIcon} />
      <span className="sr-only">{label}</span>
    </Button>
  );
}

// Page area beside the sidebar
export const SidebarInset = ({ className, ...props }: ComponentProps<"main">) => (
  <main className={cn("relative flex w-full flex-1 flex-col bg-background", className)} {...props} />
);

export const SidebarHeader = ({ className, ...props }: ComponentProps<"div">) => <div className={cn("flex flex-col gap-2 p-2", className)} {...props} />;

export const SidebarFooter = SidebarHeader;

export const SidebarContent = ({ className, ...props }: ComponentProps<"div">) => (
  <div className={cn("flex min-h-0 flex-1 flex-col overflow-auto overscroll-contain", className)} {...props} />
);

export const SidebarGroup = ({ className, ...props }: ComponentProps<"div">) => <div className={cn("flex w-full min-w-0 flex-col p-2", className)} {...props} />;

export const SidebarGroupLabel = ({ className, ...props }: ComponentProps<"div">) => (
  <div className={cn("flex h-8 shrink-0 items-center px-2 text-xs font-medium text-muted-foreground", className)} {...props} />
);

export const SidebarMenu = ({ className, ...props }: ComponentProps<"ul">) => <ul className={cn("flex w-full min-w-0 flex-col", className)} {...props} />;

// Row that anchors hover actions on its right edge
export const SidebarMenuItem = ({ className, ...props }: ComponentProps<"li">) => <li className={cn("group/item relative", className)} {...props} />;

// Full-width row button, highlighted when active
export const SidebarMenuButton = ({ isActive, className, ...props }: ComponentProps<"button"> & { isActive?: boolean }) => (
  <button
    type="button"
    data-slot="sidebar-button"
    data-active={isActive || undefined}
    className={cn(
      "flex h-9 w-full items-center gap-2 overflow-hidden rounded-lg px-2.5 text-start text-sm outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring data-active:bg-sidebar-accent data-active:font-medium data-active:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&>span:last-child]:truncate",
      className,
    )}
    {...props}
  />
);

// Fits an action at the end of a chat row.
export const SidebarMenuAction = ({ className, ...props }: ComponentProps<"button">) => (
  <button
    type="button"
    data-slot="sidebar-action"
    className={cn(
      "absolute inset-y-0 end-0.5 my-auto flex size-8 items-center justify-center rounded-md text-muted-foreground outline-hidden hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-expanded:bg-sidebar-accent [@media(pointer:coarse)]:size-11 [&>svg]:size-4",
      className,
    )}
    {...props}
  />
);

export const SidebarInput = ({ className, ...props }: ComponentProps<typeof Input>) => <Input className={cn("h-8 w-full bg-background shadow-none", className)} {...props} />;
