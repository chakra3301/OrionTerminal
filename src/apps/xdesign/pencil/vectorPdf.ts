import { jsPDF } from "jspdf";
import { svg2pdf } from "svg2pdf.js";
import regular from "open-pencil-fonts/Inter-Regular.ttf?url";
import medium from "open-pencil-fonts/Inter-Medium.ttf?url";
import semibold from "open-pencil-fonts/Inter-SemiBold.ttf?url";
import bold from "open-pencil-fonts/Inter-Bold.ttf?url";
import extraBold from "open-pencil-fonts/Inter-ExtraBold.ttf?url";

const faces = [regular,medium,semibold,bold,extraBold];

/** Keep vector text searchable using the bundled canvas fallback when a
 * viewer does not have the document's fonts. Never attach local font files. */
export async function vectorPdf(svg: Element, title: string) {
  const width = Number(svg.getAttribute("width")), height = Number(svg.getAttribute("height"));
  if (!(width > 0 && height > 0) || Math.max(width,height) > 14400) {
    throw new Error("Choose a PDF area between 1 and 14,400 points per side.");
  }
  const pdf = new jsPDF({orientation:width > height ? "landscape" : "portrait",
    unit:"pt",format:[width,height],compress:true,putOnlyUsedFonts:true});
  if (title) pdf.setProperties({title});
  const used = new Set<number>();
  // svg2pdf maps unknown families and intermediate weights to Times.
  for (const el of svg.querySelectorAll("text, tspan")) {
    const weight = el.getAttribute("font-weight");
    const family = el.getAttribute("font-family") ?? "";
    if (el.localName === "tspan" && !weight && !family && !el.hasAttribute("font-style")) continue;
    const index = Math.min(4,Math.max(0,Math.round((Number(weight) || 400)/100)-4));
    const generic = /mono|courier|consolas|menlo/i.test(family) ? "courier"
      : /^(serif|times.*|georgia|garamond)$/i.test(family) ? "times"
      : el.getAttribute("font-style") === "italic" ? "helvetica" : null;
    if (generic) {
      el.setAttribute("font-family",generic);
      el.setAttribute("font-weight",index >= 2 ? "700" : "400");
    } else {
      used.add(index);
      el.setAttribute("font-family","XDInter"+index);
      el.setAttribute("font-weight","400");
    }
  }
  for (const index of used) {
    const response = await fetch(faces[index]!);
    if (!response.ok) throw new Error("The PDF font could not be loaded.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = "";
    for(let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192));
    const family = "XDInter"+index, file = family+".ttf";
    pdf.addFileToVFS(file,btoa(binary));
    pdf.addFont(file,family,"normal");
  }
  await svg2pdf(svg,pdf,{x:0,y:0,width,height});
  return new Uint8Array(pdf.output("arraybuffer"));
}
