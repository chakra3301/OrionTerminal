import { forwardRef } from "react";
import type { LucideProps } from "lucide-react";
import { StudioMarkPaths } from "@/components/BrandMark";

export const BrowserIcon = forwardRef<SVGSVGElement, LucideProps>(function BrowserIcon(
  { size = 24, color = "currentColor", strokeWidth: _strokeWidth, absoluteStrokeWidth: _absoluteStrokeWidth, ...props }, ref,
) {
  return <svg ref={ref} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width={size} height={size} fill={color} {...props}>
    <g transform="translate(128 128) scale(.85)">
      <StudioMarkPaths />
    </g>
    {/* Sweep the tapered orbit past the lower-left shoulder, keeping the mark’s center open. */}
    <path d="M227 74C246 31 226 22 188 43C131 74 51 153 42 205C35 241 77 238 151 190C100 235 25 262 27 216C29 160 114 77 181 37C225 11 255 22 227 74Z" />
  </svg>;
});
