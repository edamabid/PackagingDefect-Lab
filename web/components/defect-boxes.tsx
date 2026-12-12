import { type ApiBox, labelFr } from "@/lib/predict"
import { cn } from "@/lib/utils"

/**
 * The defects found by the YOLO detector, drawn over the picture they were found in. The parent must be `relative` and
 * exactly the size of that picture: boxes are placed in percentages of it. Decorative: the verdict text names them.
 */
export function DefectBoxes({ boxes, labels = true, className }: { boxes?: ApiBox[]; labels?: boolean; className?: string }) {
  if (!boxes?.length) return null
  return (
    <div aria-hidden="true" className={cn("pointer-events-none absolute inset-0", className)}>
      {boxes.map(({ label, box: [x1, y1, x2, y2] }, i) => (
        <div
          key={i}
          className="absolute rounded-[3px] border-2 border-[#e5484d] shadow-[0_0_0_1px_rgb(0_0_0/0.45)]"
          style={{ left: `${x1 * 100}%`, top: `${y1 * 100}%`, width: `${(x2 - x1) * 100}%`, height: `${(y2 - y1) * 100}%` }}
        >
          {labels ? (
            // the defect's name only: the verdict beside the picture gives the score. Above the box, or inside it in the
            // top quarter of the picture, where the live view's verdict and speed chips would cover it
            <span
              className={cn(
                "absolute -left-0.5 rounded-[3px] bg-[#e5484d] px-1 text-[11px] leading-4 font-semibold whitespace-nowrap text-white",
                y1 < 0.25 ? "top-0" : "bottom-full mb-px",
              )}
            >
              {labelFr(label)}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  )
}
