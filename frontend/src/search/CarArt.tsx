import { useId } from "react";
import type { Ad } from "./api";

function finish(name: string | null) {
  const value = name?.toLowerCase() ?? "";
  if (value.includes("blue")) return ["#b2d6e9", "#5388a7", "#315474"];
  if (value.includes("white")) return ["#ffffff", "#f3f5f2", "#a6b3b2"];
  if (value.includes("red")) return ["#ec9a81", "#c25247", "#873537"];
  if (value.includes("green")) return ["#99bdae", "#518278", "#265550"];
  if (value.includes("black")) return ["#717b80", "#344347", "#1b2529"];
  return ["#e8eef1", "#a8b6bb", "#60737d"];
}

// Generic silhouettes only. No external tracking images or fabricated dealer photos.
export function CarArt({ ad }: { ad: Ad }) {
  const key = useId().replace(/[^a-z0-9]/gi, "");
  const id = (name: string) => key + name;
  const shade = (name: string) => "url(#" + id(name) + ")";
  const [bright, base, dark] = finish(ad.exterior);
  const sedan = ["sedan", "coupe", "car"].includes(ad.body?.toLowerCase() ?? "");
  const truck = ad.body?.toLowerCase() === "truck";
  return <svg viewBox="0 0 300 146" width="300" height="146" className="find-art" aria-hidden="true">
    <defs>
      <linearGradient id={id("body")} x1="0" x2=".04" y1="0" y2="1">
        <stop offset="0" stopColor={bright}/><stop offset=".34" stopColor={base}/>
        <stop offset=".45" stopColor={bright}/><stop offset=".56" stopColor={base}/>
        <stop offset=".86" stopColor={dark}/><stop offset=".96" stopColor={base}/>
      </linearGradient>
      <linearGradient id={id("window")} x1=".1" x2=".9" y1="0" y2="1">
        <stop stopColor="#6a848b"/><stop offset=".5" stopColor="#34484e"/><stop offset="1" stopColor="#182d33"/>
      </linearGradient>
      <radialGradient id={id("shadow")}>
        <stop stopColor="#193e39" stopOpacity=".36"/><stop offset="1" stopColor="#203830" stopOpacity="0"/>
      </radialGradient>
      <g id={id("wheel")}>
        <circle r="21.3" fill="#202729"/><circle r="18.5" fill="#373e40"/>
        <circle r="16.4" fill="#1b272b" stroke="#b4bfc1" strokeWidth="1.4"/>
        <circle r="11" fill="#475255" stroke="#738388"/>
        {Array.from({ length: 5 }, (_, i) => <g key={i} transform={"rotate(" + (i * 72) + ")"}>
          <path d="M-2 0 -4 -15 0 -16 1 -6 5 -15 8 -13 3 -2Z" fill="#c0cdcf"/>
          <path d="m0 -3 -2 -12 1 -1 2 10" fill="#fff"/>
        </g>)}
        <circle r="4.7" fill="#a7b3b4" stroke="#303f40"/><circle r="2.4" fill="#3a5051"/>
      </g>
    </defs>
    <ellipse cx="149" cy="118" rx="146" ry="13" fill={shade("shadow")}/>
    <g transform={sedan ? "translate(0 6) scale(1 .95)" : undefined} strokeLinejoin="round">
      <path d="M22 86H277V97L245 101H52L22 98Z" fill="#192528"/>
      {!sedan && !truck && <path d="M58 34q41 -7 93 -3M76 33v4m64 -6v4" fill="none" stroke="#43575b" strokeWidth="3.2"/>}
      <path fill={shade("body")} stroke={dark} strokeWidth="1.3" d={
        (sedan ? "M18 71 24 63 51 59 94 39 Q119 31 158 38 Q175 42 208 60" :
          truck ? "M18 64 20 55 101 55 104 32 Q134 29 162 33 Q174 34 204 58" :
          "M18 70 24 53 35 37 Q99 29 154 34 Q170 34 205 58")
        + " Q246 61 269 71 L277 81 278 94 271 98 253 99 A26 26 0 0 0 201 100 H94 A26 26 0 0 0 42 99 L21 94 16 87Z"}/>
      <path d="M18 76 68 68 208 65 259 70 205 69 93 74 57 72Z" fill={bright} opacity=".86"/>
      <path d="M89 79 110 86 183 85 207 76 193 90H105Z" fill={dark} opacity=".42"/>
      <path d="M98 91 196 87 195 91 101 93Z" fill={bright} opacity=".8"/>
      <path d="M18 87 41 92 A28 28 0 0 1 95 95 L199 95 A28 28 0 0 1 254 94 L278 89 277 98 253 100 A26 26 0 0 0 201 101 H94 A26 26 0 0 0 42 99 L21 96Z" fill="#293a3e"/>
      <path d="M100 99H195M22 94 36 97M259 97 275 95" stroke="#afbdc0" strokeWidth="2"/>
      <path d={sedan ? "M63 60 99 42 Q137 35 161 43 L196 60Z" : truck ?
        "M108 55 109 36 Q141 34 161 37 L194 58Z" :
        "M34 54 42 41 Q99 34 153 38 Q170 39 194 58 L62 57Z"}
        stroke="#213438" strokeWidth="3" fill={shade("window")}/>
      <path d={sedan ? "M143 39 149 60H138Z" : "M135 36H142L145 58H135Z"} fill="#223033"/>
      {!truck && !sedan && <path d="M80 38 73 58H67L74 38Z" fill="#223033"/>}
      {!truck && <path d={sedan ? "M109 42 94 57H113L126 40Z" : "M92 39 77 55 92 56 112 38Z"} fill="#a8c2c8" opacity=".24"/>}
      <path d="M149 43 157 43 169 55H153Z" fill="#a2bcc2" opacity=".15"/>
      <path d={truck ? "M101 56 100 92M147 61 147 93M196 60 200 79" :
        "M76 60 93 80 101 93M143 61 143 93M196 60 200 79"} stroke={dark} fill="none" strokeWidth="1"/>
      <path d="M108 66h12m33 0h12" stroke={dark} strokeLinecap="round" strokeWidth="3"/>
      <path d="M108 65h11m34 0h11" stroke={bright} strokeLinecap="round" strokeWidth="1.2"/>
      <path d="M192 61h-12q-5 -9 9 -9l5 8Z" fill="#24383e"/>
      <path d="M181 57q-2 -5 8 -4l4 5Z" fill={base}/>
      <path d="M246 69 269 72 274 80 255 76Z" fill="#d4edef" stroke={dark}/>
      <path d="M252 71 268 74 271 77 257 74Z" fill="#fffdf2"/>
      <path d="M18 64 45 65 36 71 18 72Z" fill="#aa3531"/><path d="M20 66H38" stroke="#ff9271" strokeWidth="2"/>
      <path d="M260 84H277L274 92H264Z" fill="#223136"/>
      <path d="M264 86H275" stroke="#d7eced" strokeWidth="1.8"/>
      <use href={"#" + id("wheel")} x="68" y="99"/><use href={"#" + id("wheel")} x="227" y="99"/>
    </g>
  </svg>;
}
