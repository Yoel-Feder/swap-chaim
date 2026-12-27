// A small burst when a card is finished.

const COLORS = ["--color-sun", "--color-coral", "--color-sky", "--color-accent", "--color-ink"];
const PIECES = 28;
const FINISHED = /^(all )?(done|complete|completed|finished)[!.]?$/i;

export const isFinishedList = (title: string) => FINISHED.test(title.trim());

/** Throws confetti from a card, once it's on screen in its new place. */
export function celebrate(cardId: string) {
  if (document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  requestAnimationFrame(() => {
    const card = document.querySelector(`[data-glide="${CSS.escape(cardId)}"]`);
    if (!card) return;
    const { left, top, width, height } = card.getBoundingClientRect();
    for (let i = 0; i < PIECES; i++) {
      const piece = document.createElement("span");
      piece.setAttribute("aria-hidden", "true");
      Object.assign(piece.style, {
        position: "fixed",
        zIndex: "30",
        pointerEvents: "none",
        left: `${left + width * Math.random()}px`,
        top: `${top + height / 2}px`,
        width: "8px",
        height: i % 3 ? "8px" : "14px",
        background: `var(${COLORS[i % COLORS.length]})`,
      });
      document.body.append(piece);
      const x = (Math.random() - 0.5) * 260;
      const up = 70 + Math.random() * 130;
      const turn = (Math.random() - 0.5) * 900;
      const flight = piece.animate(
        [
          { transform: "none", opacity: 1, easing: "cubic-bezier(0.1, 0.8, 0.3, 1)" },
          { transform: `translate(${x * 0.7}px, ${-up}px) rotate(${turn * 0.6}deg)`, opacity: 1, offset: 0.35, easing: "cubic-bezier(0.5, 0, 0.9, 0.6)" },
          { transform: `translate(${x}px, ${180 - up / 2}px) rotate(${turn}deg)`, opacity: 0 },
        ],
        { duration: 1100 + Math.random() * 500 },
      );
      const remove = () => piece.remove();
      flight.finished.then(remove, remove);
    }
  });
}
