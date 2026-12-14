import Link from 'next/link';

/** 內頁左上角的「‹ 上一層」。固定連到上一層而不是瀏覽器上一頁：加到主畫面全螢幕時 iPhone 沒有上一頁按鈕，從分享連結進來也沒有瀏覽紀錄。 */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} aria-label={`回到${label}`} className="-ml-1 mt-2 inline-flex min-h-11 items-center gap-1 px-1 text-sm text-link hover:underline">
      <span aria-hidden className="text-lg leading-none">‹</span>
      {label}
    </Link>
  );
}
