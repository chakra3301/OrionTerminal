// On-disk identifiers and dial order only. Rendering uses the independent
// procedural families in visualPatternScene. Preset files contain no code
// that Orion needs to execute.
const paths:[string,string,string][]=[
  ["Canvas effects", "*", "One Tweet Cellular Pattern"],
  ["Canvas effects", "*|Clear Color", "Combustible Voronoi"],
  ["Canvas effects", "*|Scroll", "Cellular Tiling"],
  ["Canvas effects", "Alpha|Speed", "Round Voronoi Border Refinement"],
  ["Misc", "Alpha|Hue|Saturation|Lightness|Size|Position X|Position Y|Hue Range|Cube Size|Perspective|Tumbler|Rotation|Separation", "FruityIndustry"],
  ["Patterns", "*|Scroll|Scale|Rotation", "Overlap Tiling"],
  ["Scenes", "*|Blend", "Frozen Wasteland"],
  ["Scenes", "*|Height A|Height B|Camera|Blend", "Alps"],
  ["Scenes", "*|Radius|CameraX|CameraY|Bend", "Protean Clouds"],
  ["Scenes", "Alpha|Speed|Brightness|Distance Fade|Dense Fog", "Xyptonjtroz"],
  ["Tunnel", "*", "Underground Passageway"],
  ["Youlean new shaders\\Background", "*", "Triangle Grid Contouring"],
  ["Youlean new shaders\\Canvas effects", "*", "Fast Minimal Animated Blocks|Perspex Web Lattice|Round Voronoi Borders|Round Voronoi Borders 2|Smooth Voronoi Contours"],
  ["Youlean new shaders\\Canvas effects", "*|Clear Color", "Combustible Voronoi"],
  ["Youlean new shaders\\Canvas effects", "Alpha|Palette|Hatch|Grain|Speed", "Contoured Layers"],
  ["Youlean new shaders\\Canvas effects", "Alpha|Speed", "Round Voronoi Border Refinement"],
  ["Youlean new shaders\\Canvas effects", "Alpha|Speed|Line Smoothing|Emboss|Scroll|Contours|Color Tone", "Alloy Plated Voronoi"],
  ["Youlean new shaders\\Clouds", "*", "Cloud Flight|Nebulous Tunnel"],
  ["Youlean new shaders\\Clouds", "*|Clear Color|Thickness", "Cheap Cloud Flythrough"],
  ["Youlean new shaders\\Object Arrays", "*", "Raymarched 2D Sierpinski|Raymarched Reflections|Simplex Weave|Transparent Cube Field|Transparent Lattice"],
  ["Youlean new shaders\\Object Arrays", "* Z|Speed Y|Speed x|No Slice", "Transparent Isoslices"],
  ["Youlean new shaders\\Object Arrays", "*|Motion", "Glowing Blocks"],
  ["Youlean new shaders\\Object Arrays", "*|Move|These|Sliders|To|See|What|They|Do", "Mobius Sierpinski"],
  ["Youlean new shaders\\Object Arrays", "*|Pattern 1|Pattern 2|Contrast", "Cellular Blocks"],
  ["Youlean new shaders\\Particles", "*", "Polar Grid Motion"],
  ["Youlean new shaders\\Patterns", "*", "Faux Layered Extrusion|Hexagonal Interlacing|Hexagonal Maze Flow|Impossible Geometric Lattice|Japanese Wave Pattern|Minimal Dual-Level Truchet|Quadtree Truchet|Random Pipe System|Raymarched Hexagonal Truchet|Simplex Truchet Weave|Square Truchet Flow|Tri Scale Truchet|Triangle Mesh With Incircles"],
  ["Youlean new shaders\\Patterns", "*|Pattern|Multi-Color|Stop Update|Motion|Scale", "Arbitrary Weave"],
  ["Youlean new shaders\\Patterns", "*|Scroll|Scale", "Diamond Octagon Truchet Pattern"],
  ["Youlean new shaders\\Patterns", "*|Scroll|Scale|Rotation", "Double Sided Quad Truchet|Double Simplex Truchet Weave|Double Simplex Wang Weave|Minimal Jigsaw|Overlap Tiling|Psuedo CJKV Characters|Random Isometric Blocks|Sketched Geometric Pattern|Triangle-Voronoi Graph Weave"],
  ["Youlean new shaders\\Patterns", "Alpha|Speed", "Wang Tile Border Animation"],
  ["Youlean new shaders\\Patterns", "Alpha|Tube Hue|Tube Sat|Tube Val|Lines Hue|Lines Sat|Lines Val|Speed|BG Only|Particle Size|p2", "Algorithmic Vector Art"],
  ["Youlean new shaders\\Scenes", "*", "Hex Voxel Scene|Hexagonal Blocks|Industrial Complex|Lunar Debris|Motion Tweening|Mountain Path|Polyhedral Gears|Polyhedral Weave"],
  ["Youlean new shaders\\Scenes", "*|Geom|Balloon X|Balloon Y|Balloon Z|Scene", "Abstract Balloon Flight"],
  ["Youlean new shaders\\Scenes", "*|Radius|FOV|Tilt|Pass Bg|Shape|Groove|Bolt|Glow Hue|Glow Saturation|Glow Lightness|Clean Glow|Glow|Power|Attack|Release|Texture", "Neon Lit Hexagons"],
  ["Youlean new shaders\\Scenes", "*|Shape", "Abstract Terrain Objects"],
  ["Youlean new shaders\\Scenes", "Alpha|Speed", "Endless Passageway"],
  ["Youlean new shaders\\Scenes", "Alpha|Speed|Ring Size|Ring Width|Radius|Ring Num|Twist|CamY|Orbit Dist", "Mobius Object"],
  ["Youlean new shaders\\Terrain", "*", "Abstract Plane|Desert Sand|Dry Rocky Gorge|Perturbed Grid|Terrain Lattice"],
  ["Youlean new shaders\\Terrain", "*|No Weave|Pan Up|Shape", "Weaved 3D Truchet"],
  ["Youlean new shaders\\Terrain", "Alpha|Speed", "Jagged Plain|Terraced Hills"],
  ["Youlean new shaders\\Tunnel", "*", "3D Cellular Tiling|Abstract Water Tunnel|Apollonian Structure|Desert Canyon|Desert Passage|Dual 3D Truchet Tiles|Fractal Flythrough|Industrial Tunnel|KIFS Flythrough|Lattice Framework|Lava Tubes|Maze Lattice|Menger Sponge Variation|Menger Variation 2|Oldschool Tube|Panelled Tube|Random Block Passage|Simplex Truchet Tubing|Steel Lattice|Traced Minkowski Tube|Twisted Geometry|Twisted Tubes|Voxel Flythrough"],
  ["Youlean new shaders\\Tunnel", "*|Alt Tunnel|Sub-Surface", "Cellular Tiled Tunnel 2"],
  ["Youlean new shaders\\Tunnel", "*|Formation|Phase|Height|Light|Falloff", "Cave Entrance"],
  ["Youlean new shaders\\Tunnel", "*|Light X|Light Y|Light Z|Look Y|Look X", "Biomine"],
  ["Youlean new shaders\\Tunnel", "*|Path", "Winding Menger Tunnel"],
  ["Youlean new shaders\\Tunnel", "*|Straight", "Abstract Island Cavern"],
  ["Youlean new shaders\\Tunnel", "*|Volume|Warping|FOV|Hue BG|Sat BG|Lightness BG", "Cellular Lattice"],
  ["Youlean new shaders\\Tunnel", "*|p5|p6", "Cubic Truchet Pattern"],
  ["Youlean new shaders\\Tunnel", "Alpha|Speed", "Entangled Vines|Full Scene Radial Blur|Luminescent Tiles"],
  ["Youlean new shaders\\Tunnel", "Alpha|Speed|Alt color", "Cellular Tiled Tunnel"],
  ["Youlean new shaders\\Tunnel", "Alpha|Speed|Cam Path|blobs", "Abstract Glassy Field"],
  ["Youlean new shaders\\Tunnel", "Alpha|Speed|FOV|Pan|Roll|Texture Scale|Look Down", "Canyon Pass"],
  ["Youlean new shaders\\Tunnel", "Alpha|Speed|Shape|Zoom Warp", "Abstract Corridor"],
  ["Youlean new shaders\\Tunnel", "Alpha|Speed|Texture Scale", "Voxel Corridor"],
  ["Youlean new shaders\\Tunnel", "nul|nul|nul|Lightness|Speed", "Subterranean Fly-Through"],
]
export const patternLabels:Record<string,string[]>={}
export const patternDefaults:Record<string,number[]>={}
export const patternGroups=new Map<string,string>()
export const patternApps:string[]=[]
for(const [folder,controls,ids] of paths){
  const labels=controls.replace('*','Alpha|Hue|Saturation|Lightness|Speed').split('|')
  for(const name of ids.split('|')){
    patternLabels[name]=labels
    patternDefaults[name]=labels.map((k,i)=>i===0?0:k==='Hue'?.62:k==='Saturation'?.72:k==='Lightness'?.53:k==='Speed'?.21:.5)
    patternGroups.set(name,folder.split('\\').at(-1)!)
    patternApps.push(folder+'\\'+name)
  }
}
