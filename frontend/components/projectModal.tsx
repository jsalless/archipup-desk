"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Image from "next/image";
import {
  FiX,
  FiFolder,
  FiAlignLeft,
  FiCheck,
  FiImage,
  FiUpload,
  FiTrash2,
} from "react-icons/fi";
import { toast } from "react-toastify";

interface ProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export function ProjectModal({ isOpen, onClose, onSuccess }: ProjectModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewUrlRef = useRef<string | null>(null);

  const clearImageSelection = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setImageFile(null);
    setImagePreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

  const handleClose = useCallback(() => {
    setName("");
    setDescription("");
    clearImageSelection();
    onClose();
  }, [clearImageSelection, onClose]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen && !loading) {
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, loading, handleClose]);

  if (!isOpen) return null;

  const handleImageChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      toast.error("Selecione uma imagem JPG, PNG ou WebP.");
      event.target.value = "";
      return;
    }

    if (file.size > 4 * 1024 * 1024) {
      toast.error("A imagem deve ter no máximo 4 MB.");
      event.target.value = "";
      return;
    }

    clearImageSelection();
    previewUrlRef.current = URL.createObjectURL(file);
    setImageFile(file);
    setImagePreview(previewUrlRef.current);
  };

  const handleRemoveImage = () => {
    clearImageSelection();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.warning("Por favor, informe o nome do projeto.");
      return;
    }

    setLoading(true);
    try {
      const token =
        typeof window !== "undefined"
          ? localStorage.getItem("partner_token") ||
            sessionStorage.getItem("partner_token")
          : null;

      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;

      let endpoint = `${API_BASE_URL}/api/projects`;
      let body: BodyInit;
      if (imageFile) {
        endpoint += "/with-image";
        const formData = new FormData();
        formData.append("name", name.trim());
        formData.append("description", description.trim());
        formData.append("image", imageFile);
        body = formData;
      } else {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify({
          name: name.trim(),
          description: description.trim() || null,
        });
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body,
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || "Erro ao criar projeto.");
      }

      toast.success(`Projeto "${name.trim()}" criado com sucesso!`);
      await onSuccess();
      handleClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar projeto.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm transition-all duration-300"
      onClick={() => !loading && handleClose()}
    >
      <div
        className="bg-white rounded-3xl w-full max-w-lg shadow-2xl border border-gray-100 overflow-hidden relative flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Accent Bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-[#16587B] via-brand-blue to-[#16587B]" />

        {/* Header */}
        <div className="px-6 pt-6 pb-4 flex items-center justify-between border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-brand-blue/5 text-brand-blue flex items-center justify-center shadow-sm">
              <FiFolder size={20} />
            </div>
            <div>
              <h2 className="text-xl font-black text-gray-900 tracking-tight">
                Novo Projeto
              </h2>
              <p className="text-xs text-gray-400 font-medium">
                Cadastre um projeto para gerenciar tarefas e equipes
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={loading}
            className="w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors disabled:opacity-50"
          >
            <FiX size={18} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
              Nome do Projeto <span className="text-brand-blue">*</span>
            </label>
            <div className="relative">
              <FiFolder
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Plataforma Partner 2.0"
                className="w-full pl-10 pr-4 py-3 bg-gray-50/70 border border-gray-200 rounded-2xl text-sm font-medium text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-blue focus:border-transparent transition-all"
                autoFocus
              />
            </div>
          </div>

          <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50/70 p-4">
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-700">
              Imagem do projeto
            </label>
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-white text-gray-400">
                {imagePreview ? (
                  <Image
                    src={imagePreview}
                    alt="Prévia da imagem do projeto"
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
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={loading}
                    className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-50"
                  >
                    <FiUpload size={14} />
                    {imageFile ? "Trocar imagem" : "Escolher imagem"}
                  </button>
                  {imageFile && (
                    <button
                      type="button"
                      onClick={handleRemoveImage}
                      disabled={loading}
                      aria-label="Remover imagem do projeto"
                      className="inline-flex items-center gap-1 rounded-xl px-2 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      <FiTrash2 size={14} />
                      Remover
                    </button>
                  )}
                </div>
                <p className="mt-1.5 truncate text-[11px] text-gray-500">
                  {imageFile ? imageFile.name : "JPG, PNG ou WebP (máx. 4 MB)"}
                </p>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
              Descrição
            </label>
            <div className="relative">
              <FiAlignLeft
                size={16}
                className="absolute left-3.5 top-3.5 text-gray-400"
              />
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Objetivos, entregáveis e escopo deste projeto..."
                rows={4}
                className="w-full pl-10 pr-4 py-3 bg-gray-50/70 border border-gray-200 rounded-2xl text-sm font-medium text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-blue focus:border-transparent transition-all resize-none"
              />
            </div>
          </div>

          {/* Footer Actions */}
          <div className="mt-4 pt-4 border-t border-gray-100 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={handleClose}
              disabled={loading}
              className="px-5 py-2.5 rounded-full text-xs font-bold uppercase tracking-wider text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="bg-brand-blue hover:bg-brand-blue-deep active:scale-95 text-white px-7 py-2.5 rounded-full font-bold text-xs uppercase tracking-wider shadow-md hover:shadow-lg transition-all flex items-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <FiCheck size={16} />
                  <span>Criar Projeto</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
