"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  FiX,
  FiCheck,
  FiUpload,
  FiUser,
  FiTrash2,
  FiMail,
  FiLock,
  FiAlertTriangle,
  FiEye,
  FiEyeOff,
  FiMove,
  FiZoomIn,
} from "react-icons/fi";
import { toast } from "react-toastify";

const DEFAULT_AVATARS = [
  "/Avatar1.svg",
  "/Avatar2.svg",
  "/Avatar3.svg",
  "/Avatar4.svg",
];

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const CROP_SIZE = 280;
const CROPPED_IMAGE_SIZE = 512;

interface CropOffset {
  x: number;
  y: number;
}

function clampCropOffset(offset: CropOffset, maxX: number, maxY: number): CropOffset {
  return {
    x: Math.max(-maxX, Math.min(maxX, offset.x)),
    y: Math.max(-maxY, Math.min(maxY, offset.y)),
  };
}

interface EditProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId?: string;
  initialFirstName: string;
  initialLastName: string;
  initialEmail: string;
  initialAvatarUrl: string;
  initialDefaultAvatar?: string | null;
  onSave: (data: {
    firstName: string;
    lastName: string;
    email: string;
    avatarUrl: string;
    defaultAvatar?: string;
    password?: string;
  }) => Promise<void> | void;
  onDeleteAccount?: () => Promise<void> | void;
}

export function EditProfileModal({
  isOpen,
  onClose,
  userId,
  initialFirstName,
  initialLastName,
  initialEmail,
  initialAvatarUrl,
  initialDefaultAvatar,
  onSave,
  onDeleteAccount,
}: EditProfileModalProps) {
  const router = useRouter();

  // Estados dos campos
  const [firstName, setFirstName] = useState(initialFirstName);
  const [lastName, setLastName] = useState(initialLastName);
  const [email, setEmail] = useState(initialEmail);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Estados de foto/avatar
  const [defaultAvatar, setDefaultAvatar] = useState(
    initialDefaultAvatar ||
      (initialAvatarUrl?.toLowerCase().includes(".svg") ? initialAvatarUrl : "/Avatar1.svg")
  );
  const [selectedAvatar, setSelectedAvatar] = useState(initialAvatarUrl || "/Avatar1.svg");
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [cropSource, setCropSource] = useState<string | null>(null);
  const [pendingFileName, setPendingFileName] = useState("");
  const [cropImageSize, setCropImageSize] = useState<{ width: number; height: number } | null>(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffset, setCropOffset] = useState<CropOffset>({ x: 0, y: 0 });
  const [cropViewportSize, setCropViewportSize] = useState(CROP_SIZE);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cropImageRef = useRef<HTMLImageElement>(null);
  const cropViewportRef = useRef<HTMLDivElement>(null);
  const cropDragRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  // Estados de controle e feedback
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Estado de confirmação de exclusão
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setFirstName(initialFirstName);
      setLastName(initialLastName);
      setEmail(initialEmail);
      setNewPassword("");
      setConfirmPassword("");
      setShowPassword(false);
      setShowDeleteConfirm(false);
      setErrorMessage(null);
      setSavedSuccess(false);
      setCropSource(null);
      setPendingFileName("");
      setCropImageSize(null);
      setCropZoom(1);
      setCropOffset({ x: 0, y: 0 });
      setCropViewportSize(CROP_SIZE);

      const resolvedDefault =
        initialDefaultAvatar ||
        (initialAvatarUrl?.toLowerCase().includes(".svg") ? initialAvatarUrl : "/Avatar1.svg");
      setDefaultAvatar(resolvedDefault);

      if (initialAvatarUrl?.startsWith("data:image") || initialAvatarUrl?.startsWith("http")) {
        setUploadedImage(initialAvatarUrl);
        setSelectedAvatar(initialAvatarUrl);
      } else {
        const preset = initialAvatarUrl || resolvedDefault || "/Avatar1.svg";
        setSelectedAvatar(preset);
        setDefaultAvatar(preset);
        setUploadedImage(null);
      }
      setFileName("");
    }
  }, [isOpen, initialFirstName, initialLastName, initialEmail, initialAvatarUrl, initialDefaultAvatar]);

  // Fecha modal com tecla ESC (se não estiver excluindo)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !deleting) {
        if (cropSource) {
          setCropSource(null);
          setPendingFileName("");
          setCropImageSize(null);
          if (fileInputRef.current) {
            fileInputRef.current.value = "";
          }
        } else {
          onClose();
        }
      }
    };
    if (isOpen) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose, deleting, cropSource]);

  useEffect(() => {
    const viewport = cropViewportRef.current;
    if (!isOpen || !cropSource || !viewport) return;

    const observer = new ResizeObserver(([entry]) => {
      const size = Math.min(CROP_SIZE, Math.round(entry.contentRect.width));
      if (size > 0) {
        setCropViewportSize(size);
      }
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [isOpen, cropSource]);

  if (!isOpen) return null;

  const currentPreview = uploadedImage || selectedAvatar;
  const cropScale = cropImageSize
    ? Math.max(cropViewportSize / cropImageSize.width, cropViewportSize / cropImageSize.height) * cropZoom
    : 0;
  const cropImageWidth = cropImageSize ? cropImageSize.width * cropScale : 0;
  const cropImageHeight = cropImageSize ? cropImageSize.height * cropScale : 0;
  const cropImageLeft = (cropViewportSize - cropImageWidth) / 2 + cropOffset.x;
  const cropImageTop = (cropViewportSize - cropImageHeight) / 2 + cropOffset.y;

  const handleSelectPresetAvatar = (avatarPath: string) => {
    setDefaultAvatar(avatarPath);
    setSelectedAvatar(avatarPath);
    setUploadedImage(null);
    setFileName("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.currentTarget.value = "";

    if (!file.type.startsWith("image/")) {
      const msg = "Selecione um arquivo de imagem válido (PNG, JPG, WebP, SVG).";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    if (file.size > 4 * 1024 * 1024) {
      const msg = "A imagem selecionada deve ter no máximo 4MB.";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    setErrorMessage(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result;
      if (typeof result === "string") {
        setPendingFileName(file.name);
        setCropImageSize(null);
        setCropViewportSize(CROP_SIZE);
        setCropZoom(1);
        setCropOffset({ x: 0, y: 0 });
        setCropSource(result);
      } else {
        const msg = "Não foi possível carregar a imagem selecionada.";
        setErrorMessage(msg);
        toast.error(msg);
      }
    };
    reader.onerror = () => {
      const msg = "Não foi possível ler a imagem selecionada.";
      setErrorMessage(msg);
      toast.error(msg);
    };
    reader.readAsDataURL(file);
  };

  const handleCropImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth, naturalHeight } = e.currentTarget;
    if (!naturalWidth || !naturalHeight) {
      const msg = "A imagem selecionada não possui dimensões válidas.";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }
    setCropImageSize({ width: naturalWidth, height: naturalHeight });
  };

  const handleCropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropImageSize) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    cropDragRef.current = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      offsetX: cropOffset.x,
      offsetY: cropOffset.y,
    };
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = cropDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !cropImageSize) return;

    const scale =
      Math.max(cropViewportSize / cropImageSize.width, cropViewportSize / cropImageSize.height) * cropZoom;
    const maxX = Math.max(0, (cropImageSize.width * scale - cropViewportSize) / 2);
    const maxY = Math.max(0, (cropImageSize.height * scale - cropViewportSize) / 2);
    setCropOffset(
      clampCropOffset(
        {
          x: drag.offsetX + e.clientX - drag.clientX,
          y: drag.offsetY + e.clientY - drag.clientY,
        },
        maxX,
        maxY
      )
    );
  };

  const handleCropZoomChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextZoom = Number(e.target.value);
    setCropZoom(nextZoom);
    if (!cropImageSize) return;

    const scale =
      Math.max(cropViewportSize / cropImageSize.width, cropViewportSize / cropImageSize.height) * nextZoom;
    const maxX = Math.max(0, (cropImageSize.width * scale - cropViewportSize) / 2);
    const maxY = Math.max(0, (cropImageSize.height * scale - cropViewportSize) / 2);
    setCropOffset((offset) => clampCropOffset(offset, maxX, maxY));
  };

  const handleConfirmCrop = () => {
    const image = cropImageRef.current;
    if (!image || !cropImageSize) return;

    try {
      const sourceSize = cropViewportSize / cropScale;
      const sourceX = Math.max(
        0,
        Math.min(cropImageSize.width - sourceSize, -cropImageLeft / cropScale)
      );
      const sourceY = Math.max(
        0,
        Math.min(cropImageSize.height - sourceSize, -cropImageTop / cropScale)
      );
      const canvas = document.createElement("canvas");
      canvas.width = CROPPED_IMAGE_SIZE;
      canvas.height = CROPPED_IMAGE_SIZE;
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("Não foi possível preparar o recorte da imagem.");
      }

      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, CROPPED_IMAGE_SIZE, CROPPED_IMAGE_SIZE);
      context.drawImage(
        image,
        sourceX,
        sourceY,
        sourceSize,
        sourceSize,
        0,
        0,
        CROPPED_IMAGE_SIZE,
        CROPPED_IMAGE_SIZE
      );

      const croppedImage = canvas.toDataURL("image/jpeg", 0.9);
      setUploadedImage(croppedImage);
      setSelectedAvatar(croppedImage);
      setFileName(pendingFileName);
      setCropSource(null);
      setPendingFileName("");
      setCropImageSize(null);
    } catch (error) {
      console.error("Erro ao recortar foto do perfil:", error);
      const msg =
        error instanceof Error ? error.message : "Não foi possível recortar a imagem selecionada.";
      setErrorMessage(msg);
      toast.error(msg);
    }
  };

  const handleRemoveUploadedImage = () => {
    setUploadedImage(null);
    setFileName("");
    setSelectedAvatar(defaultAvatar || "/Avatar1.svg");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    // Validação de senha se preenchida
    if (newPassword) {
      if (newPassword.length < 6) {
        setErrorMessage("A nova senha deve ter no mínimo 6 caracteres.");
        return;
      }
      if (newPassword !== confirmPassword) {
        setErrorMessage("A confirmação de senha não confere com a nova senha.");
        return;
      }
    }

    setLoading(true);

    try {
      const finalAvatar = uploadedImage || selectedAvatar || defaultAvatar || "/Avatar1.svg";

      // Chama a função onSave passada pelo componente pai
      await onSave({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        avatarUrl: finalAvatar,
        defaultAvatar: defaultAvatar,
        password: newPassword ? newPassword : undefined,
      });

      // Se tiver userId, atualiza também diretamente no backend
      if (userId) {
        const payload: Record<string, any> = {
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          email: email.trim(),
          avatar_url: finalAvatar,
          default_avatar: defaultAvatar,
        };
        if (newPassword) {
          payload.password = newPassword;
        }

        const res = await fetch(`${API_BASE_URL}/api/users/${userId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.detail || "Erro ao salvar alterações na API.");
        }
      }

      setSavedSuccess(true);
      toast.success("Perfil atualizado com sucesso!");
      setTimeout(() => {
        setSavedSuccess(false);
        onClose();
      }, 700);
    } catch (err: any) {
      const msg = err.message || "Falha ao atualizar perfil.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  // Excluir conta
  const handleDeleteAccount = async () => {
    setDeleting(true);
    setErrorMessage(null);

    try {
      if (onDeleteAccount) {
        await onDeleteAccount();
      } else if (userId) {
        const res = await fetch(`${API_BASE_URL}/api/users/${userId}`, {
          method: "DELETE",
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.detail || "Erro ao excluir conta na API.");
        }
      }

      // Limpa dados de autenticação locais
      localStorage.removeItem("partner_token");
      localStorage.removeItem("partner_user");
      sessionStorage.removeItem("partner_token");
      sessionStorage.removeItem("partner_user");

      toast.info("Conta excluída com sucesso.");
      onClose();
      router.push("/login");
    } catch (err: any) {
      const msg = err.message || "Não foi possível excluir a conta.";
      setErrorMessage(msg);
      toast.error(msg);
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 transition-all duration-300 animate-in fade-in"
      onClick={onClose}
    >
      <div
        className="bg-[#121214] border border-zinc-800/90 w-full max-w-lg max-h-[90vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col relative text-white animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Glow sutil no topo */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-3/4 h-24 bg-brand-blue/15 blur-3xl pointer-events-none" />

        {/* Header do Modal */}
        <div className="px-6 pt-6 pb-4 border-b border-zinc-800/80 flex items-center justify-between relative z-10 shrink-0">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
              <span>Editar Perfil</span>
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Altere seus dados, e-mail, senha ou gerencie sua conta
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-zinc-800/70 hover:bg-zinc-700 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <FiX size={18} />
          </button>
        </div>

        {/* Corpo com Scroll */}
        <div className="overflow-y-auto flex-1 p-6 space-y-6 relative z-10">
          {/* Mensagem de Erro Geral */}
          {errorMessage && (
            <div className="text-xs text-red-300 bg-red-950/60 border border-red-800/70 p-3 rounded-xl flex items-center gap-2">
              <FiAlertTriangle size={16} className="text-red-400 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Feedback de sucesso */}
          {savedSuccess && (
            <div className="bg-brand-rock/10 border border-brand-rock/30 text-brand-rock text-xs py-2.5 px-4 rounded-xl flex items-center gap-2 animate-in fade-in">
              <FiCheck size={16} className="text-brand-rock" />
              <span>Perfil atualizado com sucesso!</span>
            </div>
          )}

          {/* Seção 1: Foto e Avatar */}
          <div className="flex flex-col gap-4 p-4 rounded-2xl bg-[#18181b] border border-zinc-800/80">
            <div className="flex flex-col sm:flex-row items-center gap-5">
              {/* Preview Circular */}
              <div className="relative w-20 h-20 rounded-full overflow-hidden border-2 border-brand-blue bg-zinc-900 shadow-md shrink-0 flex items-center justify-center">
                <img
                  src={currentPreview}
                  alt="Preview"
                  className="w-full h-full object-cover"
                  onError={() => setSelectedAvatar("/Avatar1.svg")}
                />
              </div>

              {/* Botão de Upload de Foto */}
              <div className="flex-1 w-full text-center sm:text-left flex flex-col justify-center">
                <span className="text-xs font-semibold text-zinc-300 block mb-2">
                  Foto de perfil personalizada:
                </span>

                <input
                  ref={fileInputRef}
                  type="file"
                  id="profile-photo-upload"
                  accept="image/png, image/jpeg, image/jpg, image/webp, image/svg+xml"
                  onChange={handleFileUpload}
                  className="hidden"
                />

                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700/70 text-xs font-semibold text-zinc-200 hover:text-white transition-all cursor-pointer active:scale-95"
                  >
                    <FiUpload size={14} className="text-brand-rock" />
                    <span>Fazer upload de foto</span>
                  </button>

                  {uploadedImage && (
                    <button
                      type="button"
                      onClick={handleRemoveUploadedImage}
                      title="Remover foto enviada"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-950/40 hover:bg-red-900/60 border border-red-800/50 text-xs font-medium text-red-300 hover:text-red-200 transition-colors cursor-pointer"
                    >
                      <FiTrash2 size={13} />
                      <span>Remover</span>
                    </button>
                  )}
                </div>

                {fileName && (
                  <span className="text-[11px] text-zinc-400 mt-1.5 truncate max-w-xs block">
                    Arquivo: <strong className="text-zinc-200">{fileName}</strong>
                  </span>
                )}
              </div>
            </div>

            {/* Avatares Predefinidos */}
            <div className="border-t border-zinc-800/60 pt-3 flex flex-col sm:flex-row items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">
                Ou escolha um avatar padrão:
              </span>
              <div className="flex items-center gap-2">
                {DEFAULT_AVATARS.map((avatarPath, index) => {
                  const isCurrentDefault =
                    defaultAvatar.toLowerCase() === avatarPath.toLowerCase();
                  const isSelected =
                    (!uploadedImage && selectedAvatar.toLowerCase() === avatarPath.toLowerCase()) ||
                    isCurrentDefault;
                  return (
                    <button
                      key={avatarPath}
                      type="button"
                      onClick={() => handleSelectPresetAvatar(avatarPath)}
                      title={`Avatar ${index + 1}${isCurrentDefault ? " (Padrão ativo)" : ""}`}
                      className={`w-9 h-9 rounded-full overflow-hidden border-2 transition-all cursor-pointer p-0.5 relative ${
                        isSelected
                          ? "border-brand-blue scale-110 shadow-md shadow-brand-blue/30 ring-2 ring-brand-blue/20"
                          : "border-zinc-700/80 hover:border-zinc-500 opacity-60 hover:opacity-100"
                      }`}
                    >
                      <img
                        src={avatarPath}
                        alt={`Avatar ${index + 1}`}
                        className="w-full h-full object-cover rounded-full"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <form id="edit-profile-form" onSubmit={handleSubmit} className="space-y-4">
            {/* Seção 2: Dados Pessoais (Nome e Sobrenome) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5 flex items-center gap-1.5">
                  <FiUser className="text-zinc-400" />
                  <span>Nome</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Seu nome"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-[#1c1c20] border border-zinc-800 text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/20 transition-all"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5 flex items-center gap-1.5">
                  <FiUser className="text-zinc-400" />
                  <span>Sobrenome</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Seu sobrenome"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-[#1c1c20] border border-zinc-800 text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/20 transition-all"
                />
              </div>
            </div>

            {/* Seção 3: Alterar E-mail */}
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5 flex items-center gap-1.5">
                <FiMail className="text-zinc-400" />
                <span>E-mail</span>
              </label>
              <input
                type="email"
                required
                placeholder="seu.email@exemplo.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl bg-[#1c1c20] border border-zinc-800 text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/20 transition-all"
              />
            </div>

            {/* Seção 4: Alterar Senha */}
            <div className="p-4 rounded-2xl bg-[#18181b] border border-zinc-800/80 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                  <FiLock className="text-zinc-400" />
                  <span>Alterar Senha</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="text-xs text-zinc-400 hover:text-zinc-200 flex items-center gap-1 transition-colors cursor-pointer"
                >
                  {showPassword ? <FiEyeOff size={13} /> : <FiEye size={13} />}
                  <span>{showPassword ? "Ocultar" : "Mostrar"}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type={showPassword ? "text" : "password"}
                  placeholder="Nova senha (mínimo 6)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#1c1c20] border border-zinc-800 text-white placeholder-zinc-500 text-xs focus:outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/20 transition-all"
                />
                <input
                  type={showPassword ? "text" : "password"}
                  placeholder="Confirmar nova senha"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#1c1c20] border border-zinc-800 text-white placeholder-zinc-500 text-xs focus:outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/20 transition-all"
                />
              </div>
              <span className="text-[11px] text-zinc-500 block">
                Deixe em branco caso não deseje alterar sua senha.
              </span>
            </div>
          </form>

          {/* Seção 5: Exclusão de Conta */}
          <div className="p-4 rounded-2xl bg-[#18181b] border border-zinc-800/80 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <FiTrash2 size={14} className="text-zinc-400" />
                  <h4 className="text-xs font-semibold text-zinc-200">Excluir Conta</h4>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Encerre sua conta permanentemente e remova todos os seus dados.
                </p>
              </div>

              {!showDeleteConfirm && (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="self-start sm:self-auto px-3.5 py-2 rounded-xl text-xs font-medium text-red-400 bg-red-500/10 hover:bg-red-500/15 border border-red-500/20 hover:border-red-500/30 transition-all cursor-pointer shrink-0"
                >
                  Excluir conta
                </button>
              )}
            </div>

            {/* Confirmação de exclusão */}
            {showDeleteConfirm && (
              <div className="pt-3 border-t border-zinc-800/80 space-y-2.5 animate-in fade-in duration-200">
                <div className="p-3 rounded-xl bg-red-950/20 border border-red-900/30 text-xs text-red-200/90 leading-relaxed">
                  Tem certeza de que deseja prosseguir? Esta ação é irreversível e todos os seus dados serão apagados definitivamente.
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleDeleteAccount}
                    disabled={deleting}
                    className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 active:scale-95 text-white text-xs font-semibold transition-all cursor-pointer disabled:opacity-50 shadow-sm"
                  >
                    {deleting ? "Excluindo conta..." : "Sim, excluir conta"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(false)}
                    disabled={deleting}
                    className="px-4 py-2 rounded-xl bg-zinc-800/80 hover:bg-zinc-800 text-zinc-300 text-xs font-medium transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Rodapé com botões de Ação */}
        <div className="px-6 py-4 border-t border-zinc-800/80 flex items-center justify-end gap-3 bg-[#151518] relative z-10 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={loading || deleting}
            className="px-5 py-2.5 rounded-xl text-sm font-medium text-zinc-300 hover:text-white bg-zinc-800/60 hover:bg-zinc-800 transition-all cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="edit-profile-form"
            disabled={loading || deleting}
            className="px-6 py-2.5 rounded-xl text-sm font-semibold bg-brand-blue hover:bg-brand-blue-deep active:scale-95 text-white shadow-lg shadow-brand-blue/20 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <FiCheck size={16} />
            <span>{loading ? "Salvando..." : "Salvar Alterações"}</span>
          </button>
        </div>
      </div>
      {cropSource && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in"
          onClick={(e) => {
            e.stopPropagation();
            setCropSource(null);
            setPendingFileName("");
            setCropImageSize(null);
            if (fileInputRef.current) {
              fileInputRef.current.value = "";
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-photo-crop-title"
            className="w-full max-w-md rounded-3xl bg-[#121214] border border-zinc-700 shadow-2xl p-6 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="mb-5">
              <h3 id="profile-photo-crop-title" className="text-lg font-bold">
                Ajustar foto de perfil
              </h3>
              <p className="text-xs text-zinc-400 mt-1">
                Arraste a foto e ajuste o zoom para escolher o enquadramento.
              </p>
            </header>

            <div
              ref={cropViewportRef}
              className="relative mx-auto w-[280px] max-w-full aspect-square rounded-full overflow-hidden bg-black cursor-move touch-none"
              onPointerDown={handleCropPointerDown}
              onPointerMove={handleCropPointerMove}
              onPointerUp={() => {
                cropDragRef.current = null;
              }}
              onPointerCancel={() => {
                cropDragRef.current = null;
              }}
            >
              <img
                ref={cropImageRef}
                src={cropSource}
                alt="Recorte da foto de perfil"
                draggable={false}
                onLoad={handleCropImageLoad}
                onError={() => {
                  const msg = "Não foi possível abrir a imagem para recorte.";
                  setCropSource(null);
                  setPendingFileName("");
                  setErrorMessage(msg);
                  toast.error(msg);
                }}
                className="absolute max-w-none select-none pointer-events-none"
                style={{
                  width: cropImageWidth,
                  height: cropImageHeight,
                  left: cropImageLeft,
                  top: cropImageTop,
                }}
              />
              <div className="absolute inset-0 rounded-full border-2 border-white/80 pointer-events-none" />
            </div>

            <div className="mt-5 flex items-center gap-3">
              <FiMove size={16} className="text-zinc-400 shrink-0" />
              <label htmlFor="profile-photo-zoom" className="sr-only">
                Zoom da foto
              </label>
              <input
                id="profile-photo-zoom"
                type="range"
                min="1"
                max="3"
                step="0.05"
                value={cropZoom}
                onChange={handleCropZoomChange}
                disabled={!cropImageSize}
                className="w-full accent-brand-rock disabled:opacity-50"
              />
              <FiZoomIn size={17} className="text-brand-rock shrink-0" />
            </div>

            {pendingFileName && (
              <p className="mt-2 text-center text-[11px] text-zinc-500 truncate">
                {pendingFileName}
              </p>
            )}

            <footer className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setCropSource(null);
                  setPendingFileName("");
                  setCropImageSize(null);
                  if (fileInputRef.current) {
                    fileInputRef.current.value = "";
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sm font-medium text-zinc-200 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmCrop}
                disabled={!cropImageSize}
                className="px-5 py-2.5 rounded-xl bg-brand-blue hover:bg-brand-blue-deep text-sm font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Usar foto
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
