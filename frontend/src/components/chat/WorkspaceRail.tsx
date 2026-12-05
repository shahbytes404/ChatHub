import { LogOut, MessageCircle, Moon, Search, Sun } from "lucide-react";
import { authStore } from "../../core/auth-store";
import type { SidebarMode, ThemeMode } from "../../core/models";
import styles from "./ChatWorkspace.module.css";

interface WorkspaceRailProps {
  displayName: string;
  sidebarMode: SidebarMode;
  theme: ThemeMode;
  onShowChats: () => void;
  onShowSearch: () => void;
  onToggleTheme: () => void;
}

export function WorkspaceRail({
  displayName,
  sidebarMode,
  theme,
  onShowChats,
  onShowSearch,
  onToggleTheme,
}: WorkspaceRailProps) {
  return (
    <aside className={styles.rail}>
      <button className={styles.railAvatar} type="button" title="Profile">
        <span>{displayName.slice(0, 1).toUpperCase() || "U"}</span>
      </button>
      <button
        className={`${styles.railIcon} ${sidebarMode === "chats" ? styles.railIconActive : ""}`}
        type="button"
        title="Chats"
        onClick={onShowChats}>
        <MessageCircle size={18} />
      </button>
      <button
        className={`${styles.railIcon} ${sidebarMode === "search" ? styles.railIconActive : ""}`}
        type="button"
        title="Search chats"
        onClick={onShowSearch}>
        <Search size={18} />
      </button>
      <button
        className={styles.railIcon}
        type="button"
        title={
          theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
        }
        onClick={onToggleTheme}>
        {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <button
        className={`${styles.railIcon} ${styles.railIconDanger}`}
        type="button"
        title="Sign out"
        onClick={() => authStore.signOut()}>
        <LogOut size={18} />
      </button>
    </aside>
  );
}
