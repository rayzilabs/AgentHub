'use client';

import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { DeliveredFile } from '@/lib/agent-output';
import { api } from '@/lib/client-api';
import { formatSize, isImageFile } from '@/lib/file-tree';

const DELETED = '檔案已刪除';

/** 圖片放大檢視：原生 <dialog> 提供焦點鎖定與 Esc；點背景或圖片關閉 */
function ImageViewer({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={name}
      onClose={onClose}
      onClick={() => dialog.current?.close()}
      className="m-auto max-h-[92vh] max-w-[94vw] cursor-zoom-out bg-transparent p-0 backdrop:bg-black/70"
    >
      <motion.img
        src={src}
        alt={name}
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className="max-h-[92vh] max-w-[94vw] rounded-xl bg-white object-contain"
      />
    </dialog>
  );
}

/**
 * 交付的圖片直接顯示在卡片上。簽名網址只有 60 秒效期，所以掛上就取網址、立刻載入（不延後載入）；
 * 已經載好的圖之後放大不會再發請求。
 */
function ImagePreview({ file, onDeleted }: { file: DeliveredFile; onDeleted: () => void }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(false);
  const deletedRef = useRef(onDeleted);
  useEffect(() => { deletedRef.current = onDeleted; });
  useEffect(() => {
    let alive = true;
    api<{ url: string }>(`/api/files/${file.file_id}/download`)
      .then(({ url }) => { if (alive) setSrc(url); })
      .catch((e: Error) => {
        if (!alive) return;
        if (e.message === DELETED) deletedRef.current();
        else setFailed(true);
      });
    return () => { alive = false; };
  }, [file.file_id]);
  if (failed) return <p className="px-4 pt-3 text-sm text-muted">圖片預覽載入失敗，請按下載查看。</p>;
  if (!src) return <div className="mx-4 mt-3 h-48 animate-pulse rounded-xl bg-sunken" aria-hidden />;
  return (
    <>
      <button type="button" className="block w-full cursor-zoom-in px-4 pt-3" aria-label={`放大檢視 ${file.name}`} onClick={() => setZoom(true)}>
        {/* 60 秒效期的簽名網址不適合走 next/image 的最佳化快取，直接顯示原圖 */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={file.name} onError={() => setFailed(true)} className="max-h-[480px] w-full rounded-xl bg-white object-contain" />
      </button>
      {zoom && <ImageViewer src={src} name={file.name} onClose={() => setZoom(false)} />}
    </>
  );
}

function FileCard({ file }: { file: DeliveredFile }) {
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [error, setError] = useState('');
  const download = async () => {
    setBusy(true);
    setError('');
    try {
      const { url } = await api<{ url: string; name: string }>(`/api/files/${file.file_id}/download`);
      window.location.assign(url);
    } catch (e) {
      // api() 只留下伺服器的錯誤訊息，404 的訊息固定是「檔案已刪除」
      if ((e as Error).message === DELETED) setDeleted(true);
      else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li>
      <div className={`panel ${deleted ? 'opacity-60' : ''}`}>
        {!deleted && isImageFile(file.name) && <ImagePreview file={file} onDeleted={() => setDeleted(true)} />}
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className={`truncate font-medium ${deleted ? 'text-muted line-through' : ''}`}>{file.name}</p>
            <p className="truncate text-sm text-muted">
              {file.folder}・{formatSize(file.size)}
              {deleted && <span className="ml-2 text-seal">{DELETED}</span>}
            </p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm shrink-0" disabled={busy || deleted} aria-label={`下載 ${file.name}`} onClick={() => void download()}>
            下載
          </button>
        </div>
      </div>
      {error && <p role="alert" className="notice notice-error mt-2">{error}</p>}
    </li>
  );
}

export function FileCards({ files }: { files: DeliveredFile[] }) {
  if (files.length === 0) return null;
  return (
    <ul className="my-3 space-y-2">
      {files.map((f) => <FileCard key={f.file_id} file={f} />)}
    </ul>
  );
}
