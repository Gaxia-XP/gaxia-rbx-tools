// Build one request locally. The caller checks Studio state and controls submission.
export function makeMeshRequest(part, paint, parent, center, smooth, edit=false) {
    const {name, v, t, origin:[x,y,z]}=part;
    const units = part.units ?? 1000;
    if (!Number.isInteger(units) || units <= 0 || units > 1000000)
        throw Error("Invalid coordinate scale");
    const xyz = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
    if (!xyz(part.origin) || !xyz(center) || !Number.isFinite(smooth) || smooth < 0 || smooth > 180)
        throw Error("Invalid origin, center or smoothing angle");
    if (typeof name !== "string" || !name || name.includes(".") || !parent)
        throw Error("Expected a parent and a single part name");
    if (!v.length || v.length > 60000 || !t.length || t.length > 20000 ||
        !v.every(p => Array.isArray(p) && p.length === 6 && p.every(Number.isSafeInteger)) ||
        !t.every(f => Array.isArray(f) && f.length === 3 && new Set(f).size === 3 &&
            f.every(i => Number.isSafeInteger(i) && i >= 0 && i < v.length)))
        throw Error("Invalid geometry for " + name);
    const s=paint[name];
    if(typeof s !== "string" || !/^[0-9a-f]+$/.test(s) || s.length!==18*t.length) throw Error(name);
    const code=`mesh.P={} mesh.F={} mesh.C={} mesh.UV={} mesh.smooth=${smooth}
local uv=Vector2.new(0,0) local s='${s}' local k=1
local function nextColor()
    local h=tonumber(string.sub(s,k,k+5),16) k+=6
    return Color3.fromRGB(math.floor(h/65536),math.floor(h/256)%256,h%256)
end
for a,b,c in string.gmatch([[${v.map(p=>p.slice(0,3).join(',')).join(';')}]],"([%-0-9]+),([%-0-9]+),([%-0-9]+)") do
    table.insert(mesh.P,Vector3.new(-tonumber(a)/${units},tonumber(c)/${units},tonumber(b)/${units}))
end
for a,b,c in string.gmatch([[${t.map(p=>p.join(',')).join(';')}]],"(%d+),(%d+),(%d+)") do
    table.insert(mesh.F,{tonumber(a)+1,tonumber(b)+1,tonumber(c)+1})
    table.insert(mesh.C,{nextColor(),nextColor(),nextColor()})
    table.insert(mesh.UV,{uv,uv,uv})
end
assert(k==#s+1 and #mesh.P==${v.length} and #mesh.F==${t.length})`;
    const target=edit?{action:"edit",path:parent+"."+name}:
        {action:"create",name,parent,position:[center[0]-x,center[1]+z,center[2]+y],
         material:"Neon",color:"#ffffff",properties:{Anchored:true,CanCollide:false,CanTouch:false}};
    return {...target,collision:"box",ops:[{op:"run",code}]};
}
