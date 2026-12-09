"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  FiAlignLeft,
  FiCheck,
  FiImage,
  FiSettings,
  FiTrash2,
  FiUpload,
  FiX,
} from "react-icons/fi";
import { toast } from "react-toastify";

interface Project {
  id: string;
  name: string;
  description?: string | null;
  image_url?: string | null;
}

interface ProjectSettingsModalProps {
  project: Project;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
  onDeleted: () => Promise<void> | void;
}

interface ApiResponse {
  detail?: string;
  message?: string;
  warning?: string | null;
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

function getAuthHeaders(): Record<string, string> {
  const token =
    localStorage.getItem("partner_token") ||
    sessionStorage.getItem("partner_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function ProjectSettingsModal({
  project,
  onClose,
  onUpdated,
  onDeleted,
}: ProjectSettingsModalProps) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(
    project.image_url ?? null
  );
  const [removeImage, setRemoveImage] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [confirmingDeletion, setConfirmingDeletion] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewUrlRef = useRef<string | null>(null);
  const busy = saving || deleting;

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const clearImagePreview = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleImageChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Selecione uma imagem JPG, PNG ou WebP.");
      event.target.value = "";
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast.error("A imagem deve ter no máximo 4 MB.");
      event.target.value = "";
      return;
    }

    clearImagePreview();
    const previewUrl = URL.createObjectURL(file);
    previewUrlRef.current = previewUrl;
    setImageFile(file);
    setImagePreview(previewUrl);
    setRemoveImage(false);
  };

  const handleRemoveImage = () => {
    clearImagePreview();
    setImageFile(null);
    setImagePreview(null);
    setRemoveImage(Boolean(project.image_url));
  };

  const handleRestoreImage = () => {
    setRemoveImage(false);
    setImagePreview(project.image_url ?? null);
  };

  const handleCancelImageChange = () => {
    clearImagePreview();
    setImageFile(null);
    setImagePreview(project.image_url ?? null);
    setRemoveImage(false);
  };

  const handleUpdate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) {
      toast.warning("Informe o nome do projeto.");
      return;
    }

    setSaving(true);
    try {
      const headers = getAuthHeaders();
      let endpoint = `${API_BASE_URL}/api/projects/${project.id}`;
      let body: BodyInit;

      if (imageFile || removeImage) {
        endpoint += "/with-image";
        const formData = new FormData();
        formData.append("name", name.trim());
        formData.append("description", description.trim());
        formData.append("remove_image", String(removeImage));
        if (imageFile) formData.append("image", imageFile);
        body = formData;
      } else {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify({
          name: name.trim(),
          description: description.trim() || null,
        });
      }

      const response = await fetch(endpoint, {
        method: "PATCH",
        headers,
        body,
      });
      const result: ApiResponse = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(result.detail || "Não foi possível atualizar o projeto.");
      }

      toast.success("Projeto atualizado com sucesso.");
      if (result.warning) toast.warning(result.warning);
      await onUpdated();
      onClose();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível atualizar o projeto."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (confirmName.trim() !== project.name) return;

    setDeleting(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/projects/${project.id}`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ confirm_name: confirmName.trim() }),
      });
      const result: ApiResponse = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(result.detail || "Não foi possível excluir o projeto.");
      }

      toast.success(result.message || "Projeto excluído com sucesso.");
      if (result.warning) toast.warning(result.warning);
      await onDeleted();
      onClose();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível excluir o projeto."
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={() => !busy && onClose()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-settings-title"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-gray-100 bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="h-1.5 w-full bg-gradient-to-r from-[#16587B] via-brand-blue to-[#16587B]" />
        <header className="flex items-center justify-between border-b border-gray-100 px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-brand-blue/5 text-brand-blue">
              <FiSettings size={19} />
            </div>
            <div className="min-w-0">
              <h2
                id="project-settings-title"
                className="text-xl font-black tracking-tight text-gray-900"
              >
                Configurações do projeto
              </h2>
              <p className="truncate text-xs font-medium text-gray-400">
                {project.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Fechar configurações"
            className="flex h-8 w-8 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50"
          >
            <FiX size={18} />
          </button>
        </header>

        <form onSubmit={handleUpdate} className="flex flex-col gap-5 p-6">
          <div>
            <label
              htmlFor="project-name"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-700"
            >
              Nome do projeto
            </label>
            <input
              id="project-name"
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={busy}
              className="w-full rounded-2xl border border-gray-200 bg-gray-50/70 px-4 py-3 text-sm font-medium text-gray-800 outline-none transition-all focus:border-transparent focus:ring-2 focus:ring-brand-blue disabled:opacity-60"
            />
          </div>

          <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50/70 p-4">
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-700">
              Foto do projeto
            </label>
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-white text-gray-400">
                {imagePreview ? (
                  <Image
                    src={imagePreview}
                    alt="Prévia da foto do projeto"
                    width={64}
                    height={64}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <FiImage size={24} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleImageChange}
                  disabled={busy}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-50"
                  >
                    <FiUpload size={14} />
                    {imagePreview ? "Trocar foto" : "Escolher foto"}
                  </button>
                  {imageFile && (
                    <button
                      type="button"
                      onClick={handleCancelImageChange}
                      disabled={busy}
                      className="rounded-xl px-2 py-2 text-xs font-semibold text-gray-600 hover:bg-white disabled:opacity-50"
                    >
                      Cancelar troca
                    </button>
                  )}
                  {!imageFile && project.image_url && !removeImage && (
                    <button
                      type="button"
                      onClick={handleRemoveImage}
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-xl px-2 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      <FiTrash2 size={13} />
                      Remover foto
                    </button>
                  )}
                  {removeImage && (
                    <button
                      type="button"
                      onClick={handleRestoreImage}
                      disabled={busy}
                      className="rounded-xl px-2 py-2 text-xs font-semibold text-gray-600 hover:bg-white disabled:opacity-50"
                    >
                      Manter foto atual
                    </button>
                  )}
                </div>
                <p className="mt-1.5 truncate text-[11px] text-gray-500">
                  {imageFile
                    ? imageFile.name
                    : removeImage
                      ? "A foto atual será removida ao salvar."
                      : "JPG, PNG ou WebP (máx. 4 MB)"}
                </p>
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="project-description"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-700"
            >
              Descrição
            </label>
            <div className="relative">
              <FiAlignLeft
                size={16}
                className="absolute left-3.5 top-3.5 text-gray-400"
              />
              <textarea
                id="project-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                disabled={busy}
                rows={4}
                placeholder="Objetivos, entregáveis e escopo do projeto..."
                className="w-full resize-none rounded-2xl border border-gray-200 bg-gray-50/70 py-3 pl-10 pr-4 text-sm font-medium text-gray-800 outline-none transition-all placeholder:text-gray-400 focus:border-transparent focus:ring-2 focus:ring-brand-blue disabled:opacity-60"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 border-b border-gray-100 pb-6">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded-full px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy || !name.trim()}
              className="flex items-center gap-2 rounded-full bg-brand-blue px-6 py-2.5 text-xs font-bold uppercase tracking-wider text-white shadow-md transition-all hover:bg-brand-blue-deep disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              ) : (
                <FiCheck size={15} />
              )}
              Salvar alterações
            </button>
          </div>
        </form>

        <div className="px-6 pb-6">
          <div className="rounded-2xl border border-red-100 bg-red-50/70 p-4">
            <div className="flex items-start gap-3">
              <FiTrash2 size={17} className="mt-0.5 shrink-0 text-red-600" />
              <div>
                <h3 className="text-sm font-bold text-red-800">Excluir projeto</h3>
                <p className="mt-1 text-xs leading-relaxed text-red-700">
                  Esta ação é permanente. As equipes e tarefas vinculadas a este
                  projeto também serão excluídas.
                </p>
              </div>
            </div>

            {!confirmingDeletion ? (
              <button
                type="button"
                onClick={() => setConfirmingDeletion(true)}
                disabled={busy}
                className="mt-4 rounded-full border border-red-200 bg-white px-4 py-2 text-xs font-bold uppercase tracking-wider text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50"
              >
                Excluir projeto
              </button>
            ) : (
              <div className="mt-4">
                <label
                  htmlFor="confirm-project-name"
                  className="mb-1.5 block text-xs font-semibold text-red-800"
                >
                  Digite <span className="font-black">{project.name}</span> para
                  confirmar:
                </label>
                <input
                  id="confirm-project-name"
                  type="text"
                  autoComplete="off"
                  value={confirmName}
                  onChange={(event) => setConfirmName(event.target.value)}
                  disabled={busy}
                  className="w-full rounded-xl border border-red-200 bg-white px-3 py-2.5 text-sm text-gray-800 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-200 disabled:opacity-60"
                />
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmingDeletion(false);
                      setConfirmName("");
                    }}
                    disabled={busy}
                    className="rounded-full px-4 py-2 text-xs font-bold text-gray-600 transition-colors hover:bg-white disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={busy || confirmName.trim() !== project.name}
                    className="rounded-full bg-red-600 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {deleting ? "Excluindo..." : "Confirmar exclusão"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
