"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  FiArrowLeft,
  FiUsers,
  FiFolder,
  FiTrash2,
  FiSearch,
  FiBold,
  FiItalic,
  FiCode,
  FiList,
  FiCheckCircle,
  FiAlertTriangle,
  FiTrendingUp,
  FiLock,
  FiGlobe,
  FiPlus,
  FiX,
  FiHash,
  FiUserPlus,
  FiLogOut,
  FiShield,
  FiPaperclip,
  FiFileText,
  FiUploadCloud,
  FiEdit2,
  FiArrowDown,
  FiCornerUpLeft,
} from "react-icons/fi";
import { FaCrown } from "react-icons/fa";
import { IoSend } from "react-icons/io5";
import { createClient, RealtimeChannel } from "@supabase/supabase-js";
import { toast } from "react-toastify";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const realtimeSupabase =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;

interface TeamMember {
  id: string;
  email: string;
  first_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  role?: string | null;
  avatar_url?: string | null;
}

interface TeamProject {
  id: string;
  name: string;
  description?: string | null;
}

interface TeamDetail {
  id: string;
  name: string;
  description?: string | null;
  owner_id: string;
  owner?: TeamMember | null;
  project_id?: string | null;
  project?: TeamProject | null;
  is_private?: boolean;
  avatar_url?: string | null;
  members: TeamMember[];
}

interface ChatMessage {
  id: string;
  team_id: string;
  user_id: string;
  content: string;
  channel: string;
  created_at?: string | null;
  updated_at?: string | null;
  sender?: TeamMember | null;
  reactions?: Record<string, number>;
}

export interface TeamChannel {
  id: string;
  name: string;
  description?: string | null;
  is_default?: boolean;
}

const EMOJI_OPTIONS = ["👍", "🚀", "❤️", "👀", "🔥", "👏", "💡", "✅"];

export default function TeamChatPage() {
  const params = useParams();
  const router = useRouter();
  const teamId = params?.id as string;

  const [team, setTeam] = useState<TeamDetail | null>(null);
  const [loadingTeam, setLoadingTeam] = useState(true);
  const [channels, setChannels] = useState<TeamChannel[]>([]);
  const [currentChannel, setCurrentChannel] = useState("geral");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [inputText, setInputText] = useState("");
  const [sending, setSending] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [currentUserData, setCurrentUserData] = useState<TeamMember | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [localReactions, setLocalReactions] = useState<Record<string, Record<string, number>>>({});

  // Estado para modal de novo canal
  const [isChannelModalOpen, setIsChannelModalOpen] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelDescription, setNewChannelDescription] = useState("");
  const [creatingChannel, setCreatingChannel] = useState(false);

  // Estados para modal de adicionar integrante
  const [isMemberModalOpen, setIsMemberModalOpen] = useState(false);
  const [allUsers, setAllUsers] = useState<TeamMember[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [addingMemberId, setAddingMemberId] = useState<string | null>(null);

  // Estados para sair da equipe
  const [isLeaveTeamModalOpen, setIsLeaveTeamModalOpen] = useState(false);
  const [leavingTeam, setLeavingTeam] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const realtimeChannelRef = useRef<RealtimeChannel | null>(null);
  const isNearBottomRef = useRef(true);
  const prevChannelRef = useRef<string | null>(null);
  const lastMessageIdRef = useRef<string | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Headers de autenticação
  const getAuthHeader = (): Record<string, string> => {
    if (typeof window === "undefined") return {};
    const token =
      localStorage.getItem("partner_token") || sessionStorage.getItem("partner_token");
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  // Carrega usuário atual salvo
  useEffect(() => {
    if (typeof window !== "undefined") {
      const userStr =
        localStorage.getItem("partner_user") || sessionStorage.getItem("partner_user");
      if (userStr) {
        try {
          const u = JSON.parse(userStr);
          if (u?.id) {
            setCurrentUserId(u.id);
            setCurrentUserData({
              id: u.id,
              email: u.email || "",
              first_name: u.first_name || u.firstName || "",
              last_name: u.last_name || u.lastName || "",
              full_name: u.full_name || `${u.first_name || ""} ${u.last_name || ""}`.trim() || u.email,
              role: u.role || "dev",
              avatar_url: u.avatar_url || u.avatarUrl || u.default_avatar || "/Avatar1.svg",
            });
          }
        } catch (e) {
          console.error("Erro ao ler usuário salvo:", e);
        }
      }
    }
  }, []);

  // Carrega dados da equipe
  useEffect(() => {
    if (!teamId) return;

    const fetchTeam = async () => {
      setLoadingTeam(true);
      try {
        const res = await fetch(`${API_BASE_URL}/api/teams/${teamId}`, {
          headers: { ...getAuthHeader() },
        });
        if (!res.ok) {
          throw new Error("Equipe não encontrada ou você não tem acesso.");
        }
        const data = await res.json();
        setTeam(data);
      } catch (err: any) {
        toast.error(err.message || "Erro ao carregar dados da equipe.");
        router.push("/equipes");
      } finally {
        setLoadingTeam(false);
      }
    };

    fetchTeam();
  }, [teamId, router]);

  // Carrega canais da equipe
  const fetchChannels = async () => {
    if (!teamId) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/teams/${teamId}/channels`, {
        headers: { ...getAuthHeader() },
      });
      if (res.ok) {
        const data: TeamChannel[] = await res.json();
        setChannels(data);
        if (data.length > 0 && !data.some((c) => c.name === currentChannel)) {
          setCurrentChannel(data[0].name);
        }
      }
    } catch (err) {
      console.error("Erro ao carregar canais:", err);
    }
  };

  useEffect(() => {
    fetchChannels();
  }, [teamId]);

  // Criação de novo canal
  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newChannelName.trim().toLowerCase().replace("#", "").replace(/\s+/g, "-");
    if (!clean || creatingChannel || !teamId) return;

    setCreatingChannel(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/teams/${teamId}/channels`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeader(),
        },
        body: JSON.stringify({
          name: clean,
          description: newChannelDescription.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Erro ao criar canal.");
      }

      const created: TeamChannel = await res.json();
      setChannels((prev) => [...prev, created]);
      setCurrentChannel(created.name);
      setIsChannelModalOpen(false);
      setNewChannelName("");
      setNewChannelDescription("");
      toast.success(`Canal #${created.name} criado com sucesso!`);
    } catch (err: any) {
      toast.error(err.message || "Erro ao criar canal.");
    } finally {
      setCreatingChannel(false);
    }
  };

  // Carrega todos os usuários para o modal de adicionar integrantes
  const fetchAllUsers = async () => {
    setLoadingUsers(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/users`, {
        headers: getAuthHeader(),
      });
      if (res.ok) {
        const data = await res.json();
        setAllUsers(data);
      }
    } catch (err) {
      console.error("Erro ao carregar usuários:", err);
    } finally {
      setLoadingUsers(false);
    }
  };

  // Adiciona integrante à equipe
  const handleAddMember = async (userIdToAdd: string) => {
    if (!teamId || !userIdToAdd) return;
    setAddingMemberId(userIdToAdd);
    try {
      const res = await fetch(`${API_BASE_URL}/api/teams/${teamId}/members`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeader(),
        },
        body: JSON.stringify({ user_id: userIdToAdd }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || "Erro ao adicionar integrante.");
      }

      const updatedTeam = await res.json();
      setTeam(updatedTeam);
      toast.success("Integrante adicionado à equipe com sucesso!");
    } catch (err: any) {
      toast.error(err.message || "Falha ao adicionar integrante.");
    } finally {
      setAddingMemberId(null);
    }
  };

  // Remove integrante da equipe
  const handleRemoveMember = async (userIdToRemove: string) => {
    if (!teamId || !userIdToRemove) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/teams/${teamId}/members/${userIdToRemove}`, {
        method: "DELETE",
        headers: getAuthHeader(),
      });
      if (res.ok) {
        const updatedTeam = await res.json();
        setTeam(updatedTeam);
        toast.info("Integrante removido da equipe.");
      }
    } catch (err) {
      console.error("Erro ao remover integrante:", err);
    }
  };

  // Usuário sai da equipe
  const handleLeaveTeam = async () => {
    if (!teamId || !currentUserId) return;
    if (isOwner) {
      toast.warning("Você é o Tech Lead da equipe e não pode sair diretamente.");
      return;
    }

    setLeavingTeam(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/teams/${teamId}/members/${currentUserId}`, {
        method: "DELETE",
        headers: getAuthHeader(),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || "Erro ao sair da equipe.");
      }

      toast.success("Você saiu da equipe com sucesso.");
      setIsLeaveTeamModalOpen(false);
      router.push("/equipes");
    } catch (err: any) {
      toast.error(err.message || "Falha ao sair da equipe.");
    } finally {
      setLeavingTeam(false);
    }
  };

  // Carrega mensagens do canal ativo
  const fetchMessages = async (silent = false) => {
    if (!teamId) return;
    if (!silent) setLoadingMessages(true);

    try {
      const res = await fetch(
        `${API_BASE_URL}/api/teams/${teamId}/messages?channel=${currentChannel}&limit=100`,
        {
          headers: { ...getAuthHeader() },
        }
      );
      if (res.ok) {
        const data: ChatMessage[] = await res.json();
        setMessages((prev) => {
          const pendingOptimistic = prev.filter(
            (m) =>
              m.id.startsWith("temp-") &&
              !data.some((d) => d.content === m.content && d.user_id === m.user_id)
          );
          return [...data, ...pendingOptimistic];
        });
      }
    } catch (err) {
      console.error("Erro ao buscar mensagens:", err);
    } finally {
      if (!silent) setLoadingMessages(false);
    }
  };

  // Carrega ao trocar de canal + conecta Supabase Realtime Broadcast (mensagens instantâneas)
  useEffect(() => {
    if (!teamId) return;
    fetchMessages(false);

    let channelSub: RealtimeChannel | null = null;
    if (realtimeSupabase) {
      const channelKey = `team-chat:${teamId}:${currentChannel}`;
      channelSub = realtimeSupabase
        .channel(channelKey, {
          config: { broadcast: { self: false } },
        })
        .on("broadcast", { event: "new_message" }, ({ payload }) => {
          const incoming = payload as ChatMessage;
          if (!incoming?.id) return;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
        })
        .on("broadcast", { event: "replace_message" }, ({ payload }) => {
          const { tempId, message } = payload as { tempId: string; message: ChatMessage };
          if (!message?.id) return;
          setMessages((prev) => {
            if (prev.some((m) => m.id === tempId)) {
              return prev.map((m) => (m.id === tempId ? message : m));
            }
            if (prev.some((m) => m.id === message.id)) return prev;
            return [...prev, message];
          });
        })
        .on("broadcast", { event: "edit_message" }, ({ payload }) => {
          const updated = payload as ChatMessage;
          if (!updated?.id) return;
          setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        })
        .on("broadcast", { event: "delete_message" }, ({ payload }) => {
          const { id } = payload as { id: string };
          if (!id) return;
          setMessages((prev) => prev.filter((m) => m.id !== id));
        })
        .subscribe();

      realtimeChannelRef.current = channelSub;
    }

    // Fallback silencioso a cada 15s caso algum evento WebSocket se perca
    const interval = setInterval(() => {
      fetchMessages(true);
    }, 15000);

    return () => {
      clearInterval(interval);
      if (channelSub && realtimeSupabase) {
        realtimeSupabase.removeChannel(channelSub);
        if (realtimeChannelRef.current === channelSub) {
          realtimeChannelRef.current = null;
        }
      }
    };
  }, [teamId, currentChannel]);

  const handleMessagesScroll = () => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom < 120;
    setShowScrollToBottom(distanceFromBottom > 180);
  };

  const scrollToLatestMessages = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
  };

  // Auto scroll apenas ao trocar de canal ou quando chegar nova mensagem estando perto do final
  useEffect(() => {
    const latestId = messages.length > 0 ? messages[messages.length - 1].id : null;
    const channelChanged = prevChannelRef.current !== currentChannel;
    const hasNewMessage = latestId !== lastMessageIdRef.current;

    if (channelChanged) {
      prevChannelRef.current = currentChannel;
      lastMessageIdRef.current = latestId;
      isNearBottomRef.current = true;
      setShowScrollToBottom(false);
      messagesEndRef.current?.scrollIntoView({ behavior: "auto" });
      return;
    }

    if (hasNewMessage) {
      lastMessageIdRef.current = latestId;
      if (isNearBottomRef.current) {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }
    }
  }, [messages, currentChannel]);

  // Enviar Mensagem
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmedText = inputText.trim();
    if ((!trimmedText && pendingAttachments.length === 0) || uploadingMedia || !teamId) return;

    const attachmentMarkers = pendingAttachments.map((att) => {
      const safeLabel = att.name.replace(/[\[\]|()]/g, "_");
      return `[media:${att.kind}|${safeLabel}](${att.url})`;
    });
    const bodyContent = [trimmedText, ...attachmentMarkers].filter(Boolean).join("\n");
    let cleanContent = bodyContent;
    if (replyingTo) {
      const safeAuthor = replyingTo.authorName.replace(/[\[\]|]/g, " ").trim().slice(0, 60);
      const safePreview = replyingTo.preview.replace(/[\[\]|\r\n]+/g, " ").trim().slice(0, 90);
      cleanContent = `[reply:${replyingTo.id}|${safeAuthor}|${safePreview}]\n${bodyContent}`;
    }

    setSending(true);
    setPendingAttachments([]);
    setReplyingTo(null);

    // Otimista: renderização imediata na UI
    const tempId = "temp-" + Date.now();
    const optimisticMessage: ChatMessage = {
      id: tempId,
      team_id: teamId,
      user_id: currentUserId || "eu",
      content: cleanContent,
      channel: currentChannel,
      created_at: new Date().toISOString(),
      sender: currentUserData || {
        id: currentUserId || "eu",
        email: "voce@partner.local",
        full_name: "Você",
        avatar_url: "/Avatar1.svg",
      },
    };

    setMessages((prev) => [...prev, optimisticMessage]);
    setInputText("");
    textareaRef.current?.focus();

    // Envia imediatamente via Supabase Realtime para os outros membros verem sem delay
    realtimeChannelRef.current?.send({
      type: "broadcast",
      event: "new_message",
      payload: optimisticMessage,
    });

    try {
      const res = await fetch(`${API_BASE_URL}/api/teams/${teamId}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeader(),
        },
        body: JSON.stringify({
          content: cleanContent,
          channel: currentChannel,
          user_id: currentUserId,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const detailMsg =
          typeof errData.detail === "string"
            ? errData.detail
            : "Erro ao enviar mensagem.";
        throw new Error(detailMsg);
      }

      const created: ChatMessage = await res.json();
      // Substitui a mensagem temporária pela real do banco
      setMessages((prev) =>
        prev.map((msg) => (msg.id === tempId ? created : msg))
      );
      realtimeChannelRef.current?.send({
        type: "broadcast",
        event: "replace_message",
        payload: { tempId, message: created },
      });
    } catch (err: any) {
      toast.error(err.message || "Não foi possível enviar a mensagem.");
      // Remove a otimista em caso de erro
      setMessages((prev) => prev.filter((msg) => msg.id !== tempId));
      setInputText(trimmedText);
    } finally {
      setSending(false);
    }
  };

  // Excluir mensagem
  const handleDeleteMessage = async (msgId: string) => {
    if (!confirm("Tem certeza que deseja excluir esta mensagem?")) return;

    try {
      const res = await fetch(
        `${API_BASE_URL}/api/teams/${teamId}/messages/${msgId}?user_id=${currentUserId || ""}`,
        {
          method: "DELETE",
          headers: { ...getAuthHeader() },
        }
      );

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || "Erro ao excluir mensagem.");
      }

      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      toast.success("Mensagem removida.");
    } catch (err: any) {
      toast.error(err.message || "Erro ao excluir mensagem.");
    }
  };

  // Reação emoji local / feedback interativo
  const handleToggleReaction = (msgId: string, emoji: string) => {
    setLocalReactions((prev) => {
      const currentMsgReactions = prev[msgId] || {};
      const currentCount = currentMsgReactions[emoji] || 0;
      return {
        ...prev,
        [msgId]: {
          ...currentMsgReactions,
          [emoji]: currentCount > 0 ? currentCount - 1 : 1,
        },
      };
    });
  };

  // Atalhos de teclado no textarea
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && mentionCandidates.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMentionActiveIndex((prev) => (prev + 1) % mentionCandidates.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMentionActiveIndex(
          (prev) => (prev - 1 + mentionCandidates.length) % mentionCandidates.length
        );
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const chosen = mentionCandidates[mentionActiveIndex] || mentionCandidates[0];
        if (chosen) {
          handleSelectMention(chosen);
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMentionQuery(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // Formatação rápida de texto
  const insertFormat = (prefix: string, suffix: string = "") => {
    if (!textareaRef.current) return;
    const { selectionStart, selectionEnd, value } = textareaRef.current;
    const selected = value.substring(selectionStart, selectionEnd);
    const replacement = `${prefix}${selected || "texto"}${suffix}`;
    const newText =
      value.substring(0, selectionStart) +
      replacement +
      value.substring(selectionEnd);
    setInputText(newText);
  };

  // Filtro de mensagens por busca
  const filteredMessages = useMemo(() => {
    if (!searchQuery.trim()) return messages;
    const q = searchQuery.toLowerCase();
    return messages.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        m.sender?.full_name?.toLowerCase().includes(q) ||
        m.sender?.first_name?.toLowerCase().includes(q)
    );
  }, [messages, searchQuery]);

  // Filtro de usuários para adicionar na equipe
  const filteredUsers = useMemo(() => {
    if (!memberSearchQuery.trim()) return allUsers;
    const q = memberSearchQuery.toLowerCase();
    return allUsers.filter(
      (u) =>
        u.email?.toLowerCase().includes(q) ||
        u.full_name?.toLowerCase().includes(q) ||
        u.first_name?.toLowerCase().includes(q) ||
        u.last_name?.toLowerCase().includes(q)
    );
  }, [allUsers, memberSearchQuery]);

  // Identifica se o usuário atual é o Dono da Equipe
  const isOwner = Boolean(currentUserId && team?.owner_id && currentUserId === team.owner_id);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionActiveIndex, setMentionActiveIndex] = useState(0);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<
    { url: string; name: string; kind: "image" | "video" | "file" }[]
  >([]);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [editingReplyPrefix, setEditingReplyPrefix] = useState("");
  const [editingMediaSuffix, setEditingMediaSuffix] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [replyingTo, setReplyingTo] = useState<{
    id: string;
    authorName: string;
    avatarUrl: string;
    preview: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parseReplyPrefix = (raw: string) => {
    // Suporta formato novo [reply:id|author|preview] e formato antigo [reply:id|author|avatar|preview]
    const match4 = raw.match(/^\[reply:([^|\]]+)\|([^|\]]*)\|([^|\]]*)\|([^\]]*)\]\n?/);
    if (match4) {
      const authorName = match4[2];
      const matchedParticipant = teamParticipants.find(
        (p) => (p.full_name || p.email).toLowerCase() === authorName.toLowerCase()
      );
      return {
        reply: {
          id: match4[1],
          authorName,
          avatarUrl: matchedParticipant?.avatar_url || "/Avatar1.svg",
          preview: match4[4],
        },
        body: raw.slice(match4[0].length),
        rawPrefix: match4[0],
      };
    }
    const match3 = raw.match(/^\[reply:([^|\]]+)\|([^|\]]*)\|([^\]]*)\]\n?/);
    if (match3) {
      const authorName = match3[2];
      const matchedParticipant = teamParticipants.find(
        (p) => (p.full_name || p.email).toLowerCase() === authorName.toLowerCase()
      );
      return {
        reply: {
          id: match3[1],
          authorName,
          avatarUrl: matchedParticipant?.avatar_url || "/Avatar1.svg",
          preview: match3[3],
        },
        body: raw.slice(match3[0].length),
        rawPrefix: match3[0],
      };
    }
    return { reply: null, body: raw, rawPrefix: "" };
  };

  const splitTextAndMedia = (body: string) => {
    const mediaMatches = body.match(/\[media:(?:image|video|file)\|[^\]]+\]\(https?:\/\/[^\s)]+\)/g) || [];
    const textOnly = body
      .replace(/\[media:(?:image|video|file)\|[^\]]+\]\(https?:\/\/[^\s)]+\)/g, "")
      .trim();
    return {
      textOnly,
      mediaSuffix: mediaMatches.join("\n"),
    };
  };

  const scrollToMessageById = (msgId: string) => {
    const el = document.getElementById(`msg-${msgId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("bg-brand-blue/20");
    window.setTimeout(() => {
      el.classList.remove("bg-brand-blue/20");
    }, 1400);
  };

  const handleSaveEditMessage = async (msgId: string) => {
    const trimmed = editingText.trim();
    if ((!trimmed && !editingMediaSuffix) || !teamId || savingEdit) return;
    setSavingEdit(true);
    try {
      const bodyWithMedia = [trimmed, editingMediaSuffix].filter(Boolean).join("\n");
      const finalContent = editingReplyPrefix ? `${editingReplyPrefix}${bodyWithMedia}` : bodyWithMedia;
      const res = await fetch(`${API_BASE_URL}/api/teams/${teamId}/messages/${msgId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeader(),
        },
        body: JSON.stringify({ content: finalContent }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg =
          typeof data.detail === "string" ? data.detail : "Erro ao editar mensagem.";
        throw new Error(errMsg);
      }
      setMessages((prev) => prev.map((m) => (m.id === msgId ? data : m)));
      realtimeChannelRef.current?.send({
        type: "broadcast",
        event: "edit_message",
        payload: data,
      });
      setEditingMessageId(null);
      setEditingText("");
      setEditingReplyPrefix("");
      setEditingMediaSuffix("");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erro ao editar mensagem.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0 || !teamId) return;

    const token =
      typeof window !== "undefined"
        ? localStorage.getItem("partner_token") || sessionStorage.getItem("partner_token")
        : null;
    if (!token) {
      toast.error("Faça login novamente para enviar arquivos.");
      return;
    }

    setUploadingMedia(true);
    try {
      const uploadedItems: { url: string; name: string; kind: "image" | "video" | "file" }[] = [];
      for (const file of files) {
        const formData = new FormData();
        formData.append("file", file);

        const uploadRes = await fetch(`${API_BASE_URL}/api/teams/${teamId}/upload`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
        const uploadData = await uploadRes.json().catch(() => ({}));
        if (!uploadRes.ok) {
          throw new Error(uploadData.detail || `Erro ao enviar ${file.name}.`);
        }

        const kind: "image" | "video" | "file" =
          uploadData.kind === "image" || uploadData.kind === "video" ? uploadData.kind : "file";
        uploadedItems.push({
          url: uploadData.url,
          name: uploadData.name || file.name,
          kind,
        });
      }
      setPendingAttachments((prev) => [...prev, ...uploadedItems]);
      textareaRef.current?.focus();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar arquivo.");
    } finally {
      setUploadingMedia(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const teamParticipants = (() => {
    const list: { id: string; full_name?: string | null; email: string; avatar_url?: string | null }[] = [];
    if (team?.owner) list.push(team.owner);
    for (const m of team?.members || []) {
      if (!list.some((p) => p.id === m.id)) list.push(m);
    }
    return list;
  })();

  const mentionCandidates: {
    id: string;
    full_name?: string | null;
    email: string;
    avatar_url?: string | null;
    isAll?: boolean;
  }[] =
    mentionQuery === null
      ? []
      : [
          ...("all".includes(mentionQuery.toLowerCase()) ||
          "todos".includes(mentionQuery.toLowerCase())
            ? [
                {
                  id: "__all__",
                  full_name: "all",
                  email: "Notificar todos os membros da equipe",
                  avatar_url: null,
                  isAll: true,
                },
              ]
            : []),
          ...teamParticipants.filter((p) => {
            const label = (p.full_name || p.email).toLowerCase();
            return label.includes(mentionQuery.toLowerCase());
          }),
        ];

  const handleComposerChange = (value: string) => {
    setInputText(value);
    const match = value.match(/(?:^|\s)@([^\s@]*)$/);
    if (match) {
      setMentionQuery(match[1]);
      setMentionActiveIndex(0);
    } else {
      setMentionQuery(null);
      setMentionActiveIndex(0);
    }
  };

  const handleSelectMention = (member: {
    full_name?: string | null;
    email: string;
    isAll?: boolean;
  }) => {
    const mentionName = member.isAll
      ? "all"
      : (member.full_name || member.email.split("@")[0]).trim();
    setInputText((prev) => prev.replace(/(^|\s)@[^\s@]*$/, `$1@${mentionName} `));
    setMentionQuery(null);
    setMentionActiveIndex(0);
    textareaRef.current?.focus();
  };

  const renderMessageContent = (content: string) => {
    const mediaRegex = /\[media:(image|video|file)\|([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
    const elements: React.ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    const renderTextWithMentions = (text: string, keyPrefix: string): React.ReactNode => {
      if (!text) return null;
      const knownNames = teamParticipants
        .flatMap((p) => {
          const full = (p.full_name || "").trim();
          const first = full.split(/\s+/)[0] || "";
          return [full, first].filter(Boolean);
        })
        .sort((a, b) => b.length - a.length)
        .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

      const mentionGroup =
        knownNames.length > 0
          ? `@(?:${knownNames.join("|")}|[\\wÀ-ÿ.-]+)`
          : `@[\\wÀ-ÿ.-]+`;

      const pattern = new RegExp(
        `(\`[^\`]+\`|\\*\\*[^*]+\\*\\*|\\*[^*\\n]+\\*|https?:\\/\\/[^\\s<]+|${mentionGroup})`,
        "gi"
      );

      return text.split(pattern).map((part, idx) => {
        if (!part) return null;
        if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
          return (
            <code
              key={`${keyPrefix}-${idx}`}
              className="px-1.5 py-0.5 rounded bg-zinc-800 text-brand-rock font-mono text-xs border border-zinc-700"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return (
            <strong key={`${keyPrefix}-${idx}`} className="font-bold text-white">
              {renderTextWithMentions(part.slice(2, -2), `${keyPrefix}-b-${idx}`)}
            </strong>
          );
        }
        if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
          return (
            <em key={`${keyPrefix}-${idx}`} className="italic">
              {renderTextWithMentions(part.slice(1, -1), `${keyPrefix}-i-${idx}`)}
            </em>
          );
        }
        if (/^https?:\/\//i.test(part)) {
          return (
            <a
              key={`${keyPrefix}-${idx}`}
              href={part}
              target="_blank"
              rel="noopener noreferrer"
              className="text-brand-rock underline hover:text-white break-all"
            >
              {part}
            </a>
          );
        }
        if (part.startsWith("@") && part.length > 1) {
          return (
            <span
              key={`${keyPrefix}-${idx}`}
              className="inline-block bg-brand-blue/30 text-brand-rock font-semibold px-1.5 py-0.5 rounded-md border border-brand-rock/30"
            >
              {part}
            </span>
          );
        }
        return <span key={`${keyPrefix}-${idx}`}>{part}</span>;
      });
    };

    while ((match = mediaRegex.exec(content)) !== null) {
      if (match.index > lastIndex) {
        elements.push(
          <span key={`txt-${lastIndex}`}>
            {renderTextWithMentions(content.slice(lastIndex, match.index), `t-${lastIndex}`)}
          </span>
        );
      }

      const [, kind, label, url] = match;
      if (kind === "image") {
        elements.push(
          <a
            key={`img-${match.index}`}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="block mt-2 max-w-sm"
          >
            <img
              src={url}
              alt={label}
              className="rounded-xl border border-zinc-700/80 max-h-72 object-contain bg-zinc-900/60 hover:opacity-95 transition-opacity"
            />
          </a>
        );
      } else if (kind === "video") {
        elements.push(
          <div key={`vid-${match.index}`} className="mt-2 max-w-md">
            <video
              src={url}
              controls
              className="w-full rounded-xl border border-zinc-700/80 max-h-80 bg-black"
            />
          </div>
        );
      } else {
        elements.push(
          <a
            key={`file-${match.index}`}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-zinc-800/90 hover:bg-zinc-800 border border-zinc-700 text-xs text-zinc-100 transition-colors"
          >
            <FiFileText size={16} className="text-brand-rock shrink-0" />
            <span className="font-semibold truncate max-w-[260px]">{label}</span>
          </a>
        );
      }

      lastIndex = mediaRegex.lastIndex;
    }

    if (lastIndex < content.length) {
      elements.push(
        <span key={`txt-end-${lastIndex}`}>
          {renderTextWithMentions(content.slice(lastIndex), `te-${lastIndex}`)}
        </span>
      );
    }

    return elements;
  };


  const activeChannelObj = channels.find((c) => c.name === currentChannel) || {
    id: "geral",
    name: currentChannel || "geral",
    description: "Canal geral de comunicação da equipe",
  };

  // Helper de horário
  const formatTime = (isoString?: string | null) => {
    if (!isoString) return "";
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    } catch {
      return "";
    }
  };

  const formatDateLabel = (isoString?: string | null) => {
    if (!isoString) return "Hoje";
    try {
      const date = new Date(isoString);
      const today = new Date();
      if (date.toDateString() === today.toDateString()) return "Hoje";
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      if (date.toDateString() === yesterday.toDateString()) return "Ontem";
      return date.toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "short",
      });
    } catch {
      return "Hoje";
    }
  };

  return (
    <div className="flex h-screen w-full bg-[#121214] text-gray-100 overflow-hidden font-sans">
      {/* 1. SLACK WORKSPACE SIDEBAR (Canais e Integrantes) */}
      <aside className="w-72 bg-[#18181b] border-r border-zinc-800 flex flex-col shrink-0">
        {/* Topo da Sidebar: Identificação da Equipe */}
        <div className="p-4 border-b border-zinc-800/80 bg-zinc-900/40">
          <div className="flex items-center justify-between mb-2">
            <Link
              href="/equipes"
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition-colors bg-zinc-800/60 hover:bg-zinc-800 px-2.5 py-1.5 rounded-lg"
              title="Voltar para a página de equipes"
            >
              <FiArrowLeft size={13} />
              <span>Voltar às equipes</span>
            </Link>
          </div>

          <div className="flex items-center gap-2.5 mt-2">
            {team?.avatar_url ? (
              <img
                src={team.avatar_url}
                alt={team.name}
                className="w-10 h-10 rounded-xl object-cover border border-zinc-700 shadow-md shadow-brand-blue/20 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-brand-blue-deep to-brand-blue flex items-center justify-center font-bold text-lg text-white shadow-md shadow-brand-blue/20 shrink-0">
                {team?.name ? team.name.slice(0, 2).toUpperCase() : "EQ"}
              </div>
            )}
            <div className="overflow-hidden">
              <h2 className="font-bold text-white text-base truncate leading-tight">
                {team?.name || "Carregando equipe..."}
              </h2>
              {team?.project && (
                <div className="flex items-center gap-1 text-xs text-brand-rock font-medium mt-0.5 truncate">
                  <FiFolder size={11} className="shrink-0" />
                  <span className="truncate">{team.project.name}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Lista de Canais (Estilo Slack) */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          <div>
            <div className="px-2 mb-2 flex items-center justify-between text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              <span>Canais ({channels.length})</span>
              <button
                type="button"
                onClick={() => setIsChannelModalOpen(true)}
                className="px-2 py-0.5 rounded-lg bg-zinc-800/80 hover:bg-brand-blue text-zinc-300 hover:text-white transition-all flex items-center gap-1 cursor-pointer"
                title="Adicionar novo canal"
              >
                <FiPlus size={13} />
                <span className="text-[11px] font-bold">Novo</span>
              </button>
            </div>

            <div className="space-y-1">
              {channels.map((channel) => {
                const isActive = currentChannel === channel.name;
                return (
                  <button
                    key={channel.id}
                    type="button"
                    onClick={() => setCurrentChannel(channel.name)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-all duration-150 text-left cursor-pointer ${isActive
                        ? "bg-brand-blue text-white font-semibold shadow-md shadow-brand-blue/20"
                        : "text-zinc-300 hover:text-white hover:bg-zinc-800/70"
                      }`}
                  >
                    <span className="text-zinc-400 font-bold">#</span>
                    <span className="truncate">{channel.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Integrantes da Equipe */}
          <div>
            <div className="px-2 mb-2 flex items-center justify-between text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              <span>Integrantes ({team?.members?.length || 1})</span>
              <button
                type="button"
                onClick={() => {
                  setIsMemberModalOpen(true);
                  fetchAllUsers();
                }}
                className="px-2 py-0.5 rounded-lg bg-zinc-800/80 hover:bg-brand-blue text-zinc-300 hover:text-white transition-all flex items-center gap-1 cursor-pointer text-[11px] font-bold"
                title="Adicionar integrante"
              >
                <FiUserPlus size={12} />
                <span>Adicionar</span>
              </button>
            </div>

            <div className="space-y-1">
              {/* Dono / Tech Lead */}
              {team?.owner && (
                <div className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800/50 text-xs text-zinc-200">
                  <div className="relative shrink-0">
                    <img
                      src={team.owner.avatar_url || "/Avatar1.svg"}
                      alt={team.owner.full_name || team.owner.email}
                      className="w-7 h-7 rounded-full object-cover border border-zinc-700"
                    />
                    <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-brand-rock ring-1 ring-zinc-900" />
                  </div>
                  <div className="truncate flex-1">
                    <div className="font-semibold text-white flex items-center gap-1 truncate">
                      <span>{team.owner.full_name || team.owner.email}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Demais Membros */}
              {team?.members
                ?.filter((m) => m.id !== team.owner_id)
                ?.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800/50 text-xs text-zinc-200"
                  >
                    <div className="relative shrink-0">
                      <img
                        src={member.avatar_url || "/Avatar1.svg"}
                        alt={member.full_name || member.email}
                        className="w-7 h-7 rounded-full object-cover border border-zinc-700"
                      />
                      <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-brand-rock ring-1 ring-zinc-900" />
                    </div>
                    <div className="truncate flex-1">
                      <div className="font-medium text-white truncate">
                        {member.full_name || member.email}
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>

        {/* Rodapé da Sidebar: Usuário Atual */}
        <div className="p-3 border-t border-zinc-800 bg-zinc-900/60 flex items-center gap-3">
          <div className="relative shrink-0">
            <img
              src={currentUserData?.avatar_url || "/Avatar1.svg"}
              alt="Seu avatar"
              className="w-9 h-9 rounded-full object-cover border border-zinc-700"
            />
            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-brand-rock ring-2 ring-zinc-900" />
          </div>
          <div className="truncate flex-1">
            <div className="font-semibold text-white text-xs truncate">
              {currentUserData?.full_name || "Você"}
            </div>
            <div className="text-[10px] text-brand-rock flex items-center gap-1 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-brand-rock" />
              <span>Conectado no Partner</span>
            </div>
          </div>
        </div>
      </aside>

      {/* 2. ÁREA CENTRAL DO CHAT (Estilo Slack) */}
      <main
        className="flex-1 flex flex-col h-full bg-[#1e1e24] overflow-hidden relative"
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragOver) setIsDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleUploadFiles(e.dataTransfer.files);
          }
        }}
      >
        {isDragOver && (
          <div className="absolute inset-0 z-40 bg-brand-blue/25 backdrop-blur-xs border-2 border-dashed border-brand-rock flex flex-col items-center justify-center pointer-events-none">
            <div className="bg-zinc-900/95 border border-brand-rock/40 rounded-3xl px-8 py-6 flex flex-col items-center gap-2 shadow-2xl">
              <FiUploadCloud size={36} className="text-brand-rock" />
              <p className="text-sm font-bold text-white">
                Solte o arquivo para enviar em #{activeChannelObj.name}
              </p>
              <p className="text-xs text-zinc-400">
                Imagens, vídeos e documentos (máx. 50MB)
              </p>
            </div>
          </div>
        )}
        {/* Header do Canal */}
        <header className="h-16 px-6 border-b border-zinc-800/90 bg-zinc-900/70 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="text-xl font-bold text-white flex items-center gap-1.5">
              <span className="text-brand-rock font-bold">#</span>
              <span>{activeChannelObj.name}</span>
            </div>
            <div className="hidden md:block h-4 w-px bg-zinc-700" />
            <p className="hidden md:block text-xs text-zinc-400 max-w-xl truncate">
              {activeChannelObj.description || `Canal #${activeChannelObj.name}`}
            </p>
          </div>

          <div className="flex items-center gap-3">
            {/* Barra de Busca de Mensagens */}
            <div className="relative hidden sm:block">
              <FiSearch
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar no canal..."
                className="w-48 lg:w-64 pl-8 pr-3 py-1.5 rounded-xl bg-zinc-800/80 text-xs text-white placeholder-zinc-400 border border-zinc-700/60 focus:outline-none focus:border-brand-blue transition-all"
              />
            </div>

            {/* Botão Adicionar Integrante */}
            <button
              type="button"
              onClick={() => {
                setIsMemberModalOpen(true);
                fetchAllUsers();
              }}
              className="flex items-center gap-1.5 bg-brand-rock/10 hover:bg-brand-blue text-brand-rock hover:text-white border border-brand-rock/30 hover:border-brand-blue px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer shadow-xs"
              title="Adicionar novo integrante à equipe"
            >
              <FiUserPlus size={13} />
              <span className="hidden sm:inline">Adicionar integrante</span>
            </button>

            {/* Botão Sair da Equipe */}
            <button
              type="button"
              onClick={() => {
                if (isOwner) {
                  toast.warning("Você é o Tech Lead da equipe e não pode sair diretamente.");
                } else {
                  setIsLeaveTeamModalOpen(true);
                }
              }}
              className="flex items-center gap-1.5 bg-zinc-800/80 hover:bg-red-600/20 text-zinc-300 hover:text-red-400 border border-zinc-700/60 hover:border-red-500/40 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer shadow-xs"
              title={isOwner ? "Tech Lead da equipe não pode sair diretamente" : "Sair da equipe"}
            >
              <FiLogOut size={13} />
              <span className="hidden lg:inline">Sair da equipe</span>
            </button>

            {/* Contador de Membros */}
            <div className="flex items-center gap-1.5 bg-zinc-800/80 px-3 py-1.5 rounded-xl border border-zinc-700/60 text-xs text-zinc-300">
              <FiUsers size={13} className="text-brand-rock" />
              <span className="font-semibold">{team?.members?.length || 1}</span>
            </div>
          </div>
        </header>

        {/* FEED DE MENSAGENS */}
        <div
          ref={messagesContainerRef}
          onScroll={handleMessagesScroll}
          className="flex-1 overflow-y-auto p-6 space-y-4"
        >
          {/* Boas-vindas ao canal */}
          <div className="pb-6 border-b border-zinc-800/60">
            <div className="w-12 h-12 rounded-2xl bg-zinc-800 flex items-center justify-center text-2xl mb-3 border border-zinc-700/50">
              <FiHash className="text-brand-rock" size={24} />
            </div>
            <h1 className="text-xl font-bold text-white">
              Boas-vindas ao canal #{activeChannelObj.name}!
            </h1>
            <p className="text-sm text-zinc-400 mt-1 max-w-2xl">
              {activeChannelObj.description || "Este é o espaço oficial da equipe para trocar mensagens sobre este assunto."}
            </p>
          </div>

          {loadingMessages ? (
            <div className="flex items-center justify-center py-12 text-zinc-400 text-sm gap-2">
              <div className="w-5 h-5 border-2 border-brand-rock border-t-transparent rounded-full animate-spin" />
              <span>Sincronizando mensagens com a equipe...</span>
            </div>
          ) : filteredMessages.length === 0 ? (
            <div className="text-center py-12 px-4">
              <div className="w-16 h-16 rounded-full bg-zinc-800/60 flex items-center justify-center text-3xl mx-auto mb-3">
                💬
              </div>
              <h3 className="text-white font-semibold text-base">
                Nenhuma mensagem enviada neste canal ainda.
              </h3>
              <p className="text-xs text-zinc-400 mt-1">
                Envie a primeira mensagem abaixo para iniciar a conversa com a equipe!
              </p>
            </div>
          ) : (
            filteredMessages.map((msg, index) => {
              const { reply, body: messageBody, rawPrefix } = parseReplyPrefix(msg.content);
              const prevMsg = index > 0 ? filteredMessages[index - 1] : null;
              const isStacked = Boolean(
                !reply &&
                  prevMsg &&
                  prevMsg.user_id === msg.user_id &&
                  formatDateLabel(prevMsg.created_at) === formatDateLabel(msg.created_at) &&
                  formatTime(prevMsg.created_at) === formatTime(msg.created_at)
              );
              const isMe = msg.user_id === currentUserId;
              const senderName =
                msg.sender?.full_name ||
                msg.sender?.first_name ||
                msg.sender?.email ||
                "Integrante";
              const msgReactions = localReactions[msg.id] || {};
              const isEdited = Boolean(
                msg.updated_at &&
                  msg.created_at &&
                  new Date(msg.updated_at).getTime() - new Date(msg.created_at).getTime() > 1500
              );

              return (
                <div
                  key={msg.id}
                  id={`msg-${msg.id}`}
                  className={`group relative flex flex-col px-3 rounded-2xl transition-all duration-150 hover:bg-zinc-800/40 border border-transparent ${
                    isStacked ? "py-1 -mt-2" : "py-2.5 mt-1"
                  }`}
                >
                  {/* Cabeçalho de Resposta estilo Discord */}
                  {reply && (
                    <button
                      type="button"
                      onClick={() => scrollToMessageById(reply.id)}
                      className="flex items-center gap-2 mb-1 pl-4 text-left group/reply cursor-pointer max-w-full"
                      title="Ir para a mensagem original"
                    >
                      <span className="w-6 h-3 border-t-2 border-l-2 border-zinc-600 group-hover/reply:border-brand-rock rounded-tl-md shrink-0 mt-1.5" />
                      <img
                        src={reply.avatarUrl || "/Avatar1.svg"}
                        alt={reply.authorName}
                        className="w-4 h-4 rounded-full object-cover shrink-0 border border-zinc-700"
                      />
                      <span className="text-xs font-semibold text-brand-rock shrink-0">
                        @{reply.authorName}
                      </span>
                      <span className="text-xs text-zinc-400 group-hover/reply:text-zinc-200 truncate">
                        {reply.preview || "Mensagem"}
                      </span>
                    </button>
                  )}

                  <div className="flex items-start gap-3.5">
                  {/* Avatar do Autor (oculto quando empilhado) */}
                  <div className="w-10 shrink-0 mt-0.5 flex justify-center">
                    {!isStacked ? (
                      <img
                        src={msg.sender?.avatar_url || "/Avatar1.svg"}
                        alt={senderName}
                        className="w-10 h-10 rounded-xl object-cover border border-zinc-700/80 shadow-sm"
                      />
                    ) : (
                      <span className="text-[10px] text-zinc-500 opacity-0 group-hover:opacity-100 transition-opacity select-none pt-1">
                        {formatTime(msg.created_at)}
                      </span>
                    )}
                  </div>

                  {/* Conteúdo da Mensagem */}
                  <div className="flex-1 min-w-0 select-text">
                    {/* Header da Mensagem (Nome, Data) */}
                    {!isStacked && (
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="font-bold text-white text-sm hover:underline cursor-pointer">
                          {senderName}
                        </span>

                        <span className="text-[11px] text-zinc-400 ml-auto sm:ml-0">
                          {formatDateLabel(msg.created_at)} às {formatTime(msg.created_at)}
                        </span>
                      </div>
                    )}

                    {/* Modo de Edição Inline ou Conteúdo */}
                    {editingMessageId === msg.id ? (
                      <div className="space-y-2 mt-1">
                        <textarea
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              handleSaveEditMessage(msg.id);
                            } else if (e.key === "Escape") {
                              setEditingMessageId(null);
                              setEditingText("");
                              setEditingReplyPrefix("");
                              setEditingMediaSuffix("");
                            }
                          }}
                          rows={2}
                          autoFocus
                          className="w-full rounded-xl bg-zinc-900 border border-brand-blue px-3 py-2 text-sm text-white focus:outline-none resize-none"
                        />
                        {editingMediaSuffix && (
                          <div className="pointer-events-none opacity-85">
                            {renderMessageContent(editingMediaSuffix)}
                          </div>
                        )}
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => handleSaveEditMessage(msg.id)}
                            className="px-3 py-1 rounded-lg bg-brand-blue hover:bg-brand-blue-deep text-white font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {savingEdit ? "Salvando..." : "Salvar"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMessageId(null);
                              setEditingText("");
                              setEditingReplyPrefix("");
                              setEditingMediaSuffix("");
                            }}
                            className="px-3 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
                          >
                            Cancelar (Esc)
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div>
                        <div className="text-zinc-200 text-sm leading-relaxed whitespace-pre-wrap break-words">
                          {renderMessageContent(messageBody)}
                        </div>
                        {isEdited && (
                          <span className="block text-[10px] text-zinc-500 mt-0.5">
                            (editado)
                          </span>
                        )}
                      </div>
                    )}

                    {/* Barra de Reações / Badges de Emojis */}
                    {Object.values(msgReactions).some((c) => c > 0) && (
                      <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                        {Object.entries(msgReactions).map(([emoji, count]) => {
                          if (count <= 0) return null;
                          return (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => handleToggleReaction(msg.id, emoji)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-800 text-xs text-zinc-300 border border-zinc-700 hover:border-zinc-500 transition-all cursor-pointer"
                            >
                              <span>{emoji}</span>
                              <span className="font-semibold text-[11px]">{count}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  </div>

                  {/* Barra de Ações Rápidas Flutuante (Estilo Slack) */}
                  <div className="absolute right-3 -top-3 hidden group-hover:flex items-center gap-1 bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1 shadow-xl z-10">
                    {/* Botões de Reação Rápida */}
                    {["👍", "🚀", "❤️", "👀"].map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleToggleReaction(msg.id, emoji)}
                        className="p-1 hover:bg-zinc-800 rounded text-sm transition-transform active:scale-125 cursor-pointer"
                        title={`Reagir com ${emoji}`}
                      >
                        {emoji}
                      </button>
                    ))}

                    {/* Botão de Responder */}
                    <button
                      type="button"
                      onClick={() => {
                        const cleanPreview = messageBody
                          .replace(/\[media:(image|video|file)\|([^\]]+)\]\([^)]+\)/g, "📎 $2")
                          .replace(/\s+/g, " ")
                          .trim();
                        setReplyingTo({
                          id: msg.id,
                          authorName: senderName,
                          avatarUrl: msg.sender?.avatar_url || "/Avatar1.svg",
                          preview: cleanPreview || "Mensagem",
                        });
                        textareaRef.current?.focus();
                      }}
                      className="p-1 hover:bg-zinc-800 text-zinc-400 hover:text-brand-rock rounded transition-colors cursor-pointer"
                      title="Responder mensagem"
                    >
                      <FiCornerUpLeft size={13} />
                    </button>

                    {/* Botão de Editar (apenas autor) */}
                    {isMe && (
                      <button
                        type="button"
                        onClick={() => {
                          const { textOnly, mediaSuffix } = splitTextAndMedia(messageBody);
                          setEditingMessageId(msg.id);
                          setEditingText(textOnly);
                          setEditingReplyPrefix(rawPrefix);
                          setEditingMediaSuffix(mediaSuffix);
                        }}
                        className="p-1 hover:bg-zinc-800 text-zinc-400 hover:text-white rounded transition-colors cursor-pointer"
                        title="Editar mensagem"
                      >
                        <FiEdit2 size={13} />
                      </button>
                    )}

                    {/* Botão de Excluir (apenas autor ou dono) */}
                    {(isMe || currentUserId === team?.owner_id) && (
                      <button
                        type="button"
                        onClick={() => handleDeleteMessage(msg.id)}
                        className="p-1 hover:bg-red-500/20 text-zinc-400 hover:text-red-400 rounded transition-colors cursor-pointer"
                        title="Excluir mensagem"
                      >
                        <FiTrash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* 3. SLACK MESSAGE COMPOSER (Barra Rica de Envio) */}
        <div className="p-4 border-t border-zinc-800/80 bg-zinc-900/70 relative">
          {showScrollToBottom && (
            <div className="absolute -top-12 left-1/2 -translate-x-1/2 z-20">
              <button
                type="button"
                onClick={scrollToLatestMessages}
                className="bg-brand-blue hover:bg-brand-blue-deep active:scale-95 text-white px-4 py-1.5 rounded-full text-xs font-bold shadow-lg shadow-brand-blue/30 flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <FiArrowDown size={14} />
                <span>Ver mais recentes</span>
              </button>
            </div>
          )}
          <form
            onSubmit={handleSendMessage}
            className="rounded-2xl border border-zinc-700/80 bg-[#16161a] focus-within:border-brand-blue transition-all duration-200 overflow-hidden shadow-lg"
          >
            {/* Barra Superior de Formatação Rápida */}
            <div className="px-3 py-2 border-b border-zinc-800/80 flex items-center justify-between bg-zinc-900/40">
              <span className="text-xs font-semibold text-zinc-400">
                Conversando em #{activeChannelObj.name}
              </span>

              {/* Botões de Formatação Rápida e Upload */}
              <div className="flex items-center gap-1 text-zinc-400">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      handleUploadFiles(e.target.files);
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingMedia}
                  onClick={() => fileInputRef.current?.click()}
                  className="p-1.5 hover:bg-zinc-800 hover:text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1 text-xs"
                  title="Enviar imagem, vídeo ou documento"
                >
                  <FiPaperclip size={14} />
                  {uploadingMedia && <span className="text-[11px]">Enviando...</span>}
                </button>
                <div className="w-px h-4 bg-zinc-800 mx-0.5" />
                <button
                  type="button"
                  onClick={() => insertFormat("**", "**")}
                  className="p-1.5 hover:bg-zinc-800 hover:text-white rounded-lg transition-colors cursor-pointer"
                  title="Negrito (**texto**)"
                >
                  <FiBold size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormat("*", "*")}
                  className="p-1.5 hover:bg-zinc-800 hover:text-white rounded-lg transition-colors cursor-pointer"
                  title="Itálico (*texto*)"
                >
                  <FiItalic size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormat("`", "`")}
                  className="p-1.5 hover:bg-zinc-800 hover:text-white rounded-lg transition-colors cursor-pointer"
                  title="Código (`código`)"
                >
                  <FiCode size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormat("\n- ")}
                  className="p-1.5 hover:bg-zinc-800 hover:text-white rounded-lg transition-colors cursor-pointer"
                  title="Lista (- item)"
                >
                  <FiList size={14} />
                </button>
              </div>
            </div>

            {/* Barra de Resposta Ativa */}
            {replyingTo && (
              <div className="px-3.5 py-2 border-b border-zinc-800/80 bg-zinc-900/70 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <FiCornerUpLeft size={13} className="text-brand-rock shrink-0" />
                  <span className="text-zinc-400 shrink-0">Respondendo a</span>
                  <span className="font-bold text-brand-rock shrink-0">
                    @{replyingTo.authorName}
                  </span>
                  <span className="text-zinc-400 truncate">
                    {replyingTo.preview}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  className="p-1 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 cursor-pointer shrink-0"
                  title="Cancelar resposta"
                >
                  <FiX size={14} />
                </button>
              </div>
            )}

            {/* Caixa de Texto Multilinha */}
            <div className="p-3 relative">
              {(pendingAttachments.length > 0 || uploadingMedia) && (
                <div className="mb-2.5 flex flex-wrap items-center gap-2">
                  {pendingAttachments.map((att, idx) => (
                    <div
                      key={`${att.url}-${idx}`}
                      className="relative group flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-800/90 p-1.5 pr-7"
                    >
                      {att.kind === "image" ? (
                        <img
                          src={att.url}
                          alt={att.name}
                          className="h-12 w-12 rounded-lg object-cover border border-zinc-700 shrink-0"
                        />
                      ) : (
                        <div className="h-10 w-10 rounded-lg bg-zinc-900 border border-zinc-700 flex items-center justify-center text-brand-rock shrink-0">
                          <FiFileText size={16} />
                        </div>
                      )}
                      <span className="text-xs font-medium text-zinc-200 max-w-[140px] truncate">
                        {att.name}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
                        }
                        title="Remover anexo"
                        className="absolute top-1 right-1 p-0.5 rounded-full bg-zinc-900/90 text-zinc-400 hover:text-white cursor-pointer"
                      >
                        <FiX size={12} />
                      </button>
                    </div>
                  ))}
                  {uploadingMedia && (
                    <div className="flex items-center gap-2 rounded-xl border border-zinc-700/80 bg-zinc-800/60 px-3 py-2 text-xs text-zinc-300">
                      <div className="w-3.5 h-3.5 border-2 border-brand-rock border-t-transparent rounded-full animate-spin" />
                      <span>Carregando anexo...</span>
                    </div>
                  )}
                </div>
              )}
              {mentionQuery !== null && mentionCandidates.length > 0 && (
                <div className="mb-2 rounded-xl border border-zinc-700 bg-[#1e1e24] p-1.5 shadow-xl max-h-44 overflow-y-auto">
                  <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Mencionar membro
                  </p>
                  {mentionCandidates.map((member, idx) => (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => handleSelectMention(member)}
                      onMouseEnter={() => setMentionActiveIndex(idx)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                        idx === mentionActiveIndex
                          ? "bg-brand-blue/35 text-white"
                          : "text-zinc-200 hover:bg-brand-blue/25"
                      }`}
                    >
                      {member.isAll ? (
                        <div className="w-6 h-6 rounded-full bg-brand-blue/30 text-brand-rock border border-brand-rock/40 flex items-center justify-center shrink-0">
                          <FiUsers size={12} />
                        </div>
                      ) : (
                        <img
                          src={member.avatar_url || "/Avatar1.svg"}
                          alt={member.full_name || member.email}
                          className="w-6 h-6 rounded-full object-cover border border-zinc-700 shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <span className="font-semibold text-white truncate block">
                          {member.isAll ? "@all" : member.full_name || member.email}
                        </span>
                        {member.isAll && (
                          <span className="text-[10px] text-zinc-400 truncate block">
                            Notificar todos os membros da equipe
                          </span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
              <textarea
                ref={textareaRef}
                value={inputText}
                onChange={(e) => handleComposerChange(e.target.value)}
                onKeyDown={handleKeyDown}
                onPaste={(e) => {
                  const items = e.clipboardData?.items;
                  if (!items) return;
                  const pastedFiles: File[] = [];
                  for (let i = 0; i < items.length; i++) {
                    const item = items[i];
                    if (item.kind === "file") {
                      const file = item.getAsFile();
                      if (file) pastedFiles.push(file);
                    }
                  }
                  if (pastedFiles.length > 0) {
                    e.preventDefault();
                    handleUploadFiles(pastedFiles);
                  }
                }}
                rows={2}
                placeholder={`Conversar em #${activeChannelObj.name}... Use @nome para mencionar ou Ctrl+V para colar imagem (Enter para enviar)`}
                className="w-full bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none resize-none leading-relaxed"
              />
            </div>

            {/* Barra Inferior com Emojis Rápidos e Botão Enviar */}
            <div className="px-3 py-2 border-t border-zinc-800/60 flex items-center justify-between bg-zinc-900/30">
              <div className="flex items-center gap-1.5 flex-wrap">
                {EMOJI_OPTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setInputText((prev) => prev + emoji)}
                    className="p-1 hover:bg-zinc-800 rounded text-sm transition-transform active:scale-125 cursor-pointer"
                    title={`Inserir ${emoji}`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={(!inputText.trim() && pendingAttachments.length === 0) || sending || uploadingMedia}
                className="py-2 px-4 rounded-xl bg-gradient-to-r from-brand-blue-deep to-brand-blue hover:opacity-95 active:scale-95 text-white font-bold text-xs tracking-wide shadow-md shadow-brand-blue/20 transition-all flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <IoSend size={13} />
                <span>{sending ? "Enviando..." : "Enviar"}</span>
              </button>
            </div>
          </form>
        </div>
      </main>
      {/* Modal Adicionar Novo Canal */}
      {isChannelModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setIsChannelModalOpen(false)}
        >
          <div
            className="bg-[#18181b] border border-zinc-800 w-full max-w-md rounded-2xl p-6 shadow-2xl space-y-4 animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <span className="text-brand-rock font-bold text-lg">#</span>
                <span>Criar Novo Canal</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsChannelModalOpen(false)}
                className="p-1 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <FiX size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateChannel} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  Nome do Canal <strong className="text-brand-rock">*</strong>
                </label>
                <div className="flex items-center bg-[#121214] border border-zinc-700/80 rounded-xl px-3 focus-within:border-brand-blue transition-colors">
                  <span className="text-zinc-500 font-bold mr-1.5">#</span>
                  <input
                    type="text"
                    value={newChannelName}
                    onChange={(e) => setNewChannelName(e.target.value)}
                    placeholder="ex: avisos, design, reunioes"
                    required
                    maxLength={50}
                    className="w-full py-2.5 bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
                    autoFocus
                  />
                </div>
                <p className="text-[11px] text-zinc-500 mt-1">
                  Use letras minúsculas, números e hífens.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  Descrição (opcional)
                </label>
                <input
                  type="text"
                  value={newChannelDescription}
                  onChange={(e) => setNewChannelDescription(e.target.value)}
                  placeholder="Qual é o objetivo deste canal?"
                  maxLength={200}
                  className="w-full px-3 py-2.5 bg-[#121214] border border-zinc-700/80 rounded-xl text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-brand-blue transition-colors"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsChannelModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                  disabled={creatingChannel}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!newChannelName.trim() || creatingChannel}
                  className="px-4 py-2 rounded-xl bg-brand-blue hover:bg-brand-blue-deep active:scale-95 text-white font-bold text-xs shadow-md shadow-brand-blue/20 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  {creatingChannel ? "Criando..." : "Criar Canal"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 4. MODAL DE ADICIONAR INTEGRANTES */}
      {isMemberModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setIsMemberModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-[#18181b] border border-zinc-800 rounded-2xl shadow-2xl p-6 text-zinc-100 overflow-hidden flex flex-col max-h-[85vh] animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand-rock/10 text-brand-rock flex items-center justify-center border border-brand-rock/30">
                  <FiUserPlus size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    Adicionar Integrantes
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Equipe: <span className="text-zinc-200 font-medium">{team?.name}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMemberModalOpen(false)}
                className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Fechar (ESC)"
              >
                <FiX size={18} />
              </button>
            </div>

            {/* Campo de Busca */}
            <div className="my-4">
              <div className="relative">
                <FiSearch
                  size={14}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400"
                />
                <input
                  type="text"
                  value={memberSearchQuery}
                  onChange={(e) => setMemberSearchQuery(e.target.value)}
                  placeholder="Buscar por nome ou e-mail..."
                  className="w-full pl-9 pr-4 py-2.5 bg-[#121214] border border-zinc-700/80 rounded-xl text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-brand-blue transition-all"
                  autoFocus
                />
              </div>
            </div>

            {/* Lista de Usuários */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-1 divide-y divide-zinc-800/40">
              {loadingUsers ? (
                <div className="py-12 flex flex-col items-center justify-center text-zinc-400 text-xs gap-2">
                  <div className="w-6 h-6 border-2 border-brand-blue border-t-transparent rounded-full animate-spin" />
                  <span>Carregando usuários cadastrados...</span>
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="py-12 text-center text-zinc-500 text-xs">
                  Nenhum usuário encontrado para "{memberSearchQuery}".
                </div>
              ) : (
                filteredUsers.map((user) => {
                  const isOwner = user.id === team?.owner_id;
                  const isMember = team?.members?.some((m) => m.id === user.id);
                  const isAdding = addingMemberId === user.id;

                  return (
                    <div
                      key={user.id}
                      className="pt-2 flex items-center justify-between gap-3 p-2 rounded-xl hover:bg-zinc-800/50 transition-colors"
                    >
                      <div className="flex items-center gap-3 overflow-hidden">
                        <img
                          src={user.avatar_url || "/Avatar1.svg"}
                          alt={user.full_name || user.email}
                          className="w-9 h-9 rounded-full object-cover border border-zinc-700 shrink-0"
                        />
                        <div className="truncate">
                          <div className="flex items-center gap-1.5 truncate">
                            <span className="text-xs font-semibold text-white truncate">
                              {user.full_name || `${user.first_name || ""} ${user.last_name || ""}`.trim() || user.email}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {user.email}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 flex items-center gap-2">
                        {isOwner || isMember ? (
                          <span className="text-xs font-semibold text-brand-rock bg-brand-rock/10 border border-brand-rock/30 px-2.5 py-1 rounded-lg flex items-center gap-1">
                            <FiCheckCircle size={12} />
                            <span>Na equipe</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleAddMember(user.id)}
                            disabled={isAdding}
                            className="flex items-center gap-1 bg-brand-blue hover:bg-brand-blue-deep active:scale-95 text-white font-semibold text-xs px-3 py-1.5 rounded-lg shadow-md shadow-brand-blue/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {isAdding ? (
                              <>
                                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                <span>Adicionando...</span>
                              </>
                            ) : (
                              <>
                                <FiPlus size={13} />
                                <span>Adicionar</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="pt-4 mt-2 border-t border-zinc-800 flex items-center justify-between text-xs text-zinc-400">
              <span>{team?.members?.length || 1} integrante(s) atualmente</span>
              <button
                type="button"
                onClick={() => setIsMemberModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-semibold transition-colors cursor-pointer"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. MODAL DE CONFIRMAÇÃO PARA SAIR DA EQUIPE */}
      {isLeaveTeamModalOpen && (
        <div
          className="fixed inset-0 z-60 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setIsLeaveTeamModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-[#18181b] border border-red-500/40 rounded-2xl shadow-2xl p-6 text-zinc-100 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-2xl bg-red-600/15 text-red-400 border border-red-500/30 flex items-center justify-center mb-4">
              <FiLogOut size={22} />
            </div>

            <h3 className="text-base font-bold text-white mb-2">
              Sair da Equipe {team?.name}?
            </h3>
            <p className="text-xs text-zinc-300 leading-relaxed mb-4">
              Ao sair desta equipe, você não terá mais acesso às mensagens trocadas no chat, canais ou atualizações do projeto.
            </p>
            <div className="p-3 rounded-xl bg-zinc-900/80 border border-zinc-800 text-xs text-zinc-400 mb-6">
              Para retornar futuramente, o Tech Lead da equipe precisará adicioná-lo novamente.
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setIsLeaveTeamModalOpen(false)}
                disabled={leavingTeam}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleLeaveTeam}
                disabled={leavingTeam}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 active:scale-95 text-white font-bold text-xs shadow-md shadow-red-600/20 transition-all cursor-pointer disabled:opacity-50"
              >
                {leavingTeam ? "Saindo..." : "Sim, Sair da Equipe"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
