import { tr } from "./i18n";
import welcome from "./assets/branding/bori-welcome.webp";
import ready from "./assets/branding/bori-ready.webp";
import thinking from "./assets/branding/bori-thinking.webp";
import working from "./assets/branding/bori-working.webp";
import attention from "./assets/branding/bori-attention.webp";
import done from "./assets/branding/bori-done.webp";
import error from "./assets/branding/bori-error.webp";
import "./bori.css";

const poses = { welcome, ready, thinking, working, attention, done, error };
export type Pose = keyof typeof poses;

export function Bori({ pose }: { pose: Pose }) {
  return (
    <img
      className="bori"
      data-pose={pose}
      src={poses[pose]}
      alt={
        pose === "welcome" ? tr("Bori, mascote do BÓRAX, dando um joinha") : ""
      }
      draggable={false}
    />
  );
}
