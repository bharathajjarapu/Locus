import { useEffect, useEffectEvent, useState } from "react";
import { Chat } from "@/components/chat";
import { Chats } from "@/components/chats";
import { Onboard } from "@/components/onboard";
import { Search } from "@/components/search";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { preload } from "@/lib/llm";
import { useSaved } from "@/lib/saved";
import { getChats, getMessages, removeChat, saveChats, saveMessages, uid, type Message } from "@/lib/store";

// Loads settings without putting its panels on the startup path.
const loadSettings = () => import("@/components/settings");

export default function App() {
  const [onboarded, setOnboarded] = useSaved<boolean>("onboardingComplete", false);
  const [chats, setChats] = useState(getChats);
  const [active, setActive] = useSaved<string>("activeChatId", "");
  const [name, setName] = useSaved<string>("profileName", "");
  const [nerd, setNerd] = useSaved<boolean>("nerdMode", false);
  const [search, setSearch] = useState(false);
  const [settings, setSettings] = useState(false);
  const [failed, setFailed] = useState(false);
  const [Panel, setPanel] = useState<typeof import("@/components/settings").default | null>(null);
  const chat = chats.find((item) => item.id === active) ?? chats[0];

  useEffect(() => saveChats(chats), [chats]);
  useEffect(() => {
    if (onboarded) void preload();
  }, [onboarded]);

  // Adds a chat, optionally seeded with messages
  function add(name = "Chat", messages: Message[] = []) {
    const next = { id: uid(), name };
    saveMessages(next.id, messages);
    setChats((list) => [...list, next]);
    setActive(next.id);
  }

  // Starts a new chat unless the current one is still empty
  function fresh() {
    if (getMessages(chat.id).length) add();
  }

  // Deletes a chat and keeps at least one around
  function remove(id: string) {
    removeChat(id);
    const rest = chats.filter((item) => item.id !== id);
    setChats(rest.length ? rest : [{ id: uid(), name: "Chat" }]);
  }

  // Renames a chat
  const rename = (id: string, value: string) =>
    setChats((items) => items.map((item) => (item.id === id ? { ...item, name: value } : item)));

  // Pins or unpins a chat
  const pin = (id: string) =>
    setChats((items) => items.map((item) => (item.id === id ? { ...item, pinned: !item.pinned } : item)));

  // Opens settings and falls back to an in-dialog status while the chunk loads.
  function showSettings() {
    setSettings(true);
    if (Panel) return;
    setFailed(false);
    void loadSettings().then(({ default: View }) => setPanel(() => View), () => setFailed(true));
  }

  // Ctrl+K opens search and Ctrl+Shift+O starts a chat.
  const shortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === "k") setSearch((value) => !value);
    else if (event.shiftKey && key === "o") fresh();
    else return;
    event.preventDefault();
  });
  useEffect(() => {
    if (!onboarded) return;
    const onKey = (event: KeyboardEvent) => shortcut(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onboarded]);

  if (!onboarded) {
    return (
      <Onboard
        onDone={(value) => {
          setName(value);
          setOnboarded(true);
        }}
      />
    );
  }

  return (
    <SidebarProvider>
      <a href="#conversation" className="sr-only focus:not-sr-only focus:absolute focus:z-60 focus:m-3 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground">
        Skip to conversation
      </a>
      <Chats
        chats={chats}
        active={chat.id}
        onSelect={setActive}
        onNew={fresh}
        onSearch={() => setSearch(true)}
        onSettings={showSettings}
        onSettingsIntent={() => void loadSettings().catch(() => {})}
        onRename={rename}
        onPin={pin}
        onDelete={remove}
      />
      <SidebarInset id="conversation" tabIndex={-1} className="min-h-0 min-w-0">
        <Chat
          key={chat.id}
          chat={chat}
          name={name}
          nerd={nerd}
          onTitle={(value) => rename(chat.id, value)}
          onFork={(messages) => add(`${chat.name} (Fork)`, messages)}
          onNew={fresh}
        />
      </SidebarInset>
      <Search open={search} setOpen={setSearch} chats={chats} onSelect={setActive} />
      {Panel ? (
        <Panel open={settings} setOpen={setSettings} name={name} setName={setName} nerd={nerd} setNerd={setNerd} chats={chats} setChats={setChats} />
      ) : (
        <Dialog open={settings} onOpenChange={setSettings}>
          <DialogContent>
            <DialogTitle>Settings</DialogTitle>
            {failed ? (
              <>
                <p role="alert" className="text-muted-foreground">Settings could not load. Reload the page to try again.</p>
                <Button variant="outline" className="justify-self-start" onClick={() => window.location.reload()}>Reload page</Button>
              </>
            ) : <p role="status" className="text-muted-foreground">Loading settings…</p>}
          </DialogContent>
        </Dialog>
      )}
    </SidebarProvider>
  );
}
