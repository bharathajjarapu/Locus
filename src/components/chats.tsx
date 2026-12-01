import { useEffect, useState } from "react";
import { Menu } from "@base-ui/react/menu";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Delete02Icon, MoreHorizontalIcon, PencilEdit01Icon, Pin02Icon, Search01Icon, Settings02Icon } from "@hugeicons/core-free-icons";
import { Mark } from "@/components/header";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import type { Chat } from "@/lib/store";

type Props = {
  chats: Chat[];
  active: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  onSearch: () => void;
  onSettings: () => void;
  onSettingsIntent: () => void;
  onRename: (id: string, name: string) => void;
  onPin: (id: string) => void;
  onDelete: (id: string) => void;
};

const item = "flex min-h-9 cursor-default items-center gap-2 rounded-md px-2 text-sm outline-hidden data-highlighted:bg-muted [@media(pointer:coarse)]:min-h-11";

export function Chats({ chats, active, onSelect, onNew, onSearch, onSettings, onSettingsIntent, onRename, onPin, onDelete }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, setPending] = useState<Chat | null>(null);
  const [menu] = useState(Menu.createHandle<Chat>);
  const { dismiss, open } = useSidebar();

  useEffect(() => {
    if (!open) menu.close();
  }, [menu, open]);

  // Saves a new name and leaves edit mode
  const rename = (id: string, name: string) => {
    if (name.trim()) onRename(id, name.trim());
    setEditing(null);
  };

  // Runs an action and closes the mobile drawer
  const close = (action: () => void) => () => {
    action();
    dismiss();
  };

  // Menu row with an icon and label
  const link = (icon: typeof Add01Icon, label: string, action: () => void, className?: string) => (
    <SidebarMenuItem>
      <SidebarMenuButton className={className} onClick={close(action)}>
        <HugeiconsIcon icon={icon} /> {label}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );

  // Sidebar row for one chat
  const row = (chat: Chat) => (
    <SidebarMenuItem key={chat.id}>
      {editing === chat.id ? (
        <SidebarInput
          autoFocus
          defaultValue={chat.name}
          aria-label="Chat name"
          onBlur={(event) => rename(chat.id, event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) rename(chat.id, event.currentTarget.value);
            if (event.key === "Escape") setEditing(null);
          }}
        />
      ) : (
        <>
          <SidebarMenuButton isActive={chat.id === active} aria-current={chat.id === active ? "page" : undefined} title={chat.name} className="pe-10 [@media(pointer:coarse)]:pe-12" onClick={close(() => onSelect(chat.id))}>
            <span>{chat.name}</span>
          </SidebarMenuButton>
          <Menu.Trigger handle={menu} payload={chat} render={<SidebarMenuAction />} aria-label={`Actions for ${chat.name}`}>
            <HugeiconsIcon icon={MoreHorizontalIcon} />
          </Menu.Trigger>
        </>
      )}
    </SidebarMenuItem>
  );

  // Sidebar group of chats under a label
  const group = (label: string, list: Chat[]) => list.length > 0 && (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarMenu>{list.map(row)}</SidebarMenu>
    </SidebarGroup>
  );

  return (
    <Sidebar>
      <SidebarHeader className="gap-4 px-3.5 pt-4 pb-3">
        <div className="px-1.5"><Mark /></div>
        <SidebarMenu className="gap-1">
          {link(Add01Icon, "New chat", onNew, "bg-sidebar-primary font-medium text-sidebar-primary-foreground hover:bg-sidebar-primary/90 hover:text-sidebar-primary-foreground")}
          {link(Search01Icon, "Search chats", onSearch, "text-muted-foreground")}
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent className="border-t border-sidebar-border px-1.5 pt-2">
        {group("Pinned", chats.filter((chat) => chat.pinned))}
        {group("Chats", chats.filter((chat) => !chat.pinned))}
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border px-3.5 py-2.5">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onPointerEnter={onSettingsIntent} onFocus={onSettingsIntent} onClick={close(onSettings)}>
              <HugeiconsIcon icon={Settings02Icon} /> Settings
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <Menu.Root handle={menu} modal={false}>
        {({ payload: chat }) => chat && (
          <Menu.Portal>
            <Menu.Positioner sideOffset={6} align="end" className="z-60">
              <Menu.Popup className="w-36 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg outline-none">
                <Menu.Item className={item} onClick={() => onPin(chat.id)}><HugeiconsIcon icon={Pin02Icon} size={16} />{chat.pinned ? "Unpin" : "Pin"}</Menu.Item>
                <Menu.Item className={item} onClick={() => setEditing(chat.id)}><HugeiconsIcon icon={PencilEdit01Icon} size={16} />Rename</Menu.Item>
                <Menu.Item className={`${item} text-destructive`} onClick={() => setPending(chat)}><HugeiconsIcon icon={Delete02Icon} size={16} />Delete</Menu.Item>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        )}
      </Menu.Root>
      <Dialog open={!!pending} onOpenChange={(open) => { if (!open) setPending(null); }}>
        <DialogContent showCloseButton={false} aria-describedby="delete-chat">
          <DialogTitle>Delete chat?</DialogTitle>
          <p id="delete-chat" className="wrap-anywhere text-muted-foreground">“{pending?.name}” and its messages will be deleted from this device.</p>
          <div className="flex justify-end gap-2">
            <Button autoFocus variant="outline" onClick={() => setPending(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => { if (pending) onDelete(pending.id); setPending(null); }}>Delete chat</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Sidebar>
  );
}
