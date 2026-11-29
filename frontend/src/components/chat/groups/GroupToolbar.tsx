import { Info, Pencil, Trash2, UserPlus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { MEMBER_ROLES } from "../../../core/constants";
import type { Conversation } from "../../../core/models";
import styles from "./GroupToolbar.module.css";

interface GroupToolbarProps {
  children: ReactNode;
  headerClassName: string;
  conversation: Conversation;
  currentUserId?: string;
  onAddPeople: () => void;
  onRename: (title: string | null) => Promise<boolean>;
  onRemoveMember: (userId: string) => Promise<boolean>;
}

export function GroupToolbar({
  children,
  headerClassName,
  conversation,
  currentUserId,
  onAddPeople,
  onRename,
  onRemoveMember,
}: GroupToolbarProps) {
  const [activePanel, setActivePanel] = useState<"info" | "title" | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [updating, setUpdating] = useState(false);
  const { members, title } = conversation;
  const role = members.find((member) => member.userId === currentUserId)?.role;
  const canManageGroup =
    role === MEMBER_ROLES.OWNER || role === MEMBER_ROLES.ADMIN;
  const showGroupInfo = activePanel === "info";
  const showTitleEditor = activePanel === "title" && canManageGroup;
  const nextTitle = titleDraft.trim() || null;

  const updateGroup = async (update: () => Promise<boolean>) => {
    setUpdating(true);
    try {
      return await update();
    } finally {
      setUpdating(false);
    }
  };

  return (
    <>
      <header className={headerClassName}>
        {children}
        <div className={styles.toolbar} role="group" aria-label="Group actions">
          <button
            className={`icon-button ${showGroupInfo ? "active" : ""}`}
            type="button"
            title="Group info"
            aria-expanded={showGroupInfo}
            disabled={updating}
            onClick={() => setActivePanel(showGroupInfo ? null : "info")}>
            <Info size={20} />
          </button>
          {canManageGroup ? (
            <>
              <button
                className={`icon-button ${showTitleEditor ? "active" : ""}`}
                type="button"
                title="Edit group title"
                aria-expanded={showTitleEditor}
                disabled={updating}
                onClick={() => {
                  setTitleDraft(title ?? "");
                  setActivePanel(showTitleEditor ? null : "title");
                }}>
                <Pencil size={20} />
              </button>
              <button
                className="icon-button"
                type="button"
                title="Add people"
                disabled={updating}
                onClick={onAddPeople}>
                <UserPlus size={20} />
              </button>
            </>
          ) : null}
        </div>
      </header>

      {showGroupInfo ? (
        <section className={styles.groupInfo} aria-label="Group members">
          <strong>
            {members.length} {members.length === 1 ? "member" : "members"}
          </strong>
          <ul className={styles.memberList}>
            {members.map((member) => (
              <li key={member.userId} className={styles.member}>
                <span>{member.displayName}</span>
                <small className="muted">{member.role.toLowerCase()}</small>
                {canManageGroup &&
                member.userId !== currentUserId &&
                member.role !== MEMBER_ROLES.OWNER ? (
                  <button
                    className="icon-button danger ghost"
                    type="button"
                    title="Remove member"
                    aria-label={`Remove ${member.displayName}`}
                    disabled={updating}
                    onClick={() =>
                      void updateGroup(() => onRemoveMember(member.userId))
                    }>
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {showTitleEditor ? (
        <form
          className={styles.renameForm}
          onSubmit={async (event) => {
            event.preventDefault();
            if (updating || nextTitle === title) {
              return;
            }
            if (await updateGroup(() => onRename(nextTitle))) {
              setActivePanel(null);
            }
          }}>
          <input
            className={styles.renameInput}
            aria-label="Group title"
            placeholder="Group title"
            value={titleDraft}
            maxLength={120}
            disabled={updating}
            onChange={(event) => setTitleDraft(event.target.value)}
          />
          <button
            className={styles.saveButton}
            type="submit"
            disabled={updating || nextTitle === title}>
            {updating ? "Saving…" : "Save"}
          </button>
        </form>
      ) : null}
    </>
  );
}
