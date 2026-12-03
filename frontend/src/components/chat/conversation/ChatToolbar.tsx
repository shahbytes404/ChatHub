import { Ban, Info, Pencil, Trash2, UserPlus } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { MEMBER_ROLES } from "../../../core/constants";
import type { Conversation } from "../../../core/models";
import styles from "./ChatToolbar.module.css";
import { getOtherMember } from "../../../utils/conversation-utils";

interface ChatToolbarProps {
  children: ReactNode;
  conversation: Conversation;
  currentUserId?: string;
  onAddPeople: () => void;
  onRename: (title: string | null) => Promise<boolean>;
  onRemoveMember: (userId: string) => Promise<boolean>;
  onBlockUser: (userId: string) => void;
  onUnblockUser: (userId: string) => void;
  blockedByMe: boolean;
}

export function ChatToolbar({
  children,
  conversation,
  currentUserId,
  onAddPeople,
  onRename,
  onRemoveMember,
  onBlockUser,
  onUnblockUser,
  blockedByMe,
}: ChatToolbarProps) {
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

  const otherMember = useMemo(
    () => getOtherMember(conversation, currentUserId),
    [conversation, currentUserId],
  );

  const canAddPeople = useMemo(() => {
    if (!conversation) {
      return false;
    }
    if (conversation.type === "DIRECT") {
      return true;
    }
    return canManageGroup;
  }, [canManageGroup, conversation]);

  const groupToolbar = () => (
    <>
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
      ) : null}
    </>
  );

  const directToolbar = () => (
    <>
      {otherMember ? (
        blockedByMe ? (
          <button
            className="icon-button"
            type="button"
            title="Unblock user"
            onClick={() => onUnblockUser(otherMember.userId)}>
            <Ban size={20} />
          </button>
        ) : (
          <button
            className="icon-button danger"
            type="button"
            title="Block user"
            onClick={() => onBlockUser(otherMember.userId)}>
            <Ban size={20} />
          </button>
        )
      ) : null}
    </>
  );

  return (
    <>
      <header className={styles.chatHeader}>
        {children}

        <div className={styles.toolbar}>
          {canAddPeople ? (
            <button
              className="icon-button"
              type="button"
              title="Add people"
              onClick={onAddPeople}>
              <UserPlus size={20} />
            </button>
          ) : null}
          {conversation.type === "GROUP" ? groupToolbar() : directToolbar()}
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

      {conversation.type === "DIRECT" && blockedByMe ? (
        <section className={styles.blockNotice} aria-live="polite">
          You blocked this user. Unblock to send messages.
        </section>
      ) : null}
    </>
  );
}
