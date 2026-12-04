import { useState } from "react";
import { getTelegramProfilePhotoUrl } from "../../telegram";

type UserAvatarProps = {
  className: string;
  displayName: string;
  telegramUserId: string;
};

export default function UserAvatar({ className, displayName, telegramUserId }: UserAvatarProps) {
  const photoUrl = getTelegramProfilePhotoUrl(telegramUserId);
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);
  const showPhoto = Boolean(photoUrl && photoUrl !== failedPhotoUrl);
  const fallback = displayName.trim().slice(0, 1) || "?";

  return <span className={className} role="img" aria-label={`当前用户：${displayName}`}>
    {showPhoto ? <img className="workspace-layout-avatar-image" src={photoUrl} alt="" referrerPolicy="no-referrer" onError={() => setFailedPhotoUrl(photoUrl ?? null)} /> : fallback}
  </span>;
}
