import { readFileSync } from "node:fs";

// The keycaps and the cursor: the same function the plugin draws `playtest input` with. plugin/build.mjs copies it here.
const marksSource = readFileSync(new URL("./input-marks.luau", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const pointerSource = `local GaxiaVirtualInput = (function()
${marksSource}` + String.raw`
 local players=game:GetService("Players")
 local run=game:GetService("RunService")
 local inset=game:GetService("GuiService")
 local input=game:GetService("UserInputService")
 assert(run:IsStudio(),"Studio playtest required")
 local native=assert(input:CreateVirtualInput(),"VirtualInput unavailable")
 local marks=inputMarks(players.LocalPlayer,"GaxiaVirtualInputPointer")
 local gui=marks.gui
 local tip=workspace.CurrentCamera.ViewportSize/2
 local forward=Vector2.new(0,-1)
 local function pointFor(button)
  assert(button:IsA("GuiButton") and button:IsDescendantOf(gui.Parent) and button.Interactable,"Expected an interactive PlayerGui button")
  local ancestor=button
  while ancestor and not ancestor:IsA("ScreenGui") do
   assert(not ancestor:IsA("GuiObject") or ancestor.Visible,"Button is hidden")
   ancestor=ancestor.Parent
  end
  assert(ancestor and ancestor.Enabled and button.AbsoluteSize.X>0 and button.AbsoluteSize.Y>0,"Button has no visible layout")
  return button.AbsolutePosition+button.AbsoluteSize/2+inset:GetGuiInset()
 end
 local mousePoint
 local function click(button,options)
  options=options or {}
  local start=tip
  local initial=forward
  local finish=pointFor(button)
  local delta=finish-start
  local reach=math.min(145,delta.Magnitude*.62)
  local first=start+initial*reach
  local last=finish-(if delta.Magnitude>0 then delta.Unit else initial)*reach*.65
  if delta:Dot(initial)<0 then last+=Vector2.new(-initial.Y,initial.X)*reach*.7 end
  local elapsed=0
  local duration=math.clamp(options.moveTime or .95,.01,5)
  repeat
   elapsed+=run.RenderStepped:Wait()
   local f=math.min(elapsed/duration,1)
   local u=f*f*(3-2*f)
   local a=start:Lerp(first,u)
   local b=first:Lerp(last,u)
   local c=last:Lerp(finish,u)
   local left=a:Lerp(b,u)
   local right=b:Lerp(c,u)
   local tangent=right-left
   tip=left:Lerp(right,u)
   if tangent.Magnitude>.0001 then forward=tangent.Unit end
   marks.move(tip)
  until elapsed>=duration
  task.wait(math.clamp(options.leadTime or .12,0,5))
  finish=pointFor(button)
  tip=finish
  marks.move(finish)
  native:SendMouseButton(finish,Enum.UserInputType.MouseButton1,true,0)
  marks.press(finish)
  mousePoint=finish
  run.RenderStepped:Wait()
  native:SendMouseButton(finish,Enum.UserInputType.MouseButton1,false,0)
  mousePoint=nil
  marks.release()
  task.wait(math.clamp(options.lingerTime or .25,0,5))
  return finish
 end
 local held={}
 local function keyCode(key)
  if typeof(key)=="string" then key=Enum.KeyCode[key] end
  assert(typeof(key)=="EnumItem" and key.EnumType==Enum.KeyCode,"Expected Roblox KeyCode")
  return key
 end
 local function addKey(key,label)
  return marks.addKey(keyCode(key),label)
 end
 local function setKey(key,pressed,label)
  key=keyCode(key)
  marks.addKey(key,label)
  if (held[key]==true)==pressed then return end
  native:SendKey(pressed,key,false)
  held[key]=pressed or nil
  marks.key(key,pressed)
 end
 local function cleanup()
  for key in pairs(held) do pcall(function() native:SendKey(false,key,false) end) end
  if mousePoint then pcall(function() native:SendMouseButton(mousePoint,Enum.UserInputType.MouseButton1,false,0) end) end
  marks.close(0)
 end
 return {click=click,addKey=addKey,keyDown=function(k,l) setKey(k,true,l) end,keyUp=function(k) setKey(k,false) end,cleanup=cleanup}
end)()`;
export function withVirtualPointer(clientCode) {
  return `${pointerSource}\nlocal result=table.pack(pcall(function()\n${clientCode}\nend))\nGaxiaVirtualInput.cleanup()\nif not result[1] then error(result[2],0) end\nreturn table.unpack(result,2,result.n)`;
}
