const pointerSource = String.raw`local GaxiaVirtualInput = (function()
 local players=game:GetService("Players")
 local run=game:GetService("RunService")
 local tween=game:GetService("TweenService")
 local inset=game:GetService("GuiService")
 local input=game:GetService("UserInputService")
 assert(run:IsStudio(),"Studio playtest required")
 local native=assert(input:CreateVirtualInput(),"VirtualInput unavailable")
 local gui=Instance.new("ScreenGui")
 gui.Name="GaxiaVirtualInputPointer"
 gui.DisplayOrder=10000
 gui.ScreenInsets=Enum.ScreenInsets.None
 gui.ResetOnSpawn=false
 gui.Parent=players.LocalPlayer:WaitForChild("PlayerGui")
 local function frame(parent,name)
  local f=Instance.new("Frame")
  f.Name=name
  f.Active=false
  f.Interactable=false
  f.BorderSizePixel=0
  f.BackgroundTransparency=1
  f.Parent=parent
  return f
 end
 local arrow=frame(gui,"Arrow")
 arrow.AnchorPoint=Vector2.new(.5,.5)
 arrow.Size=UDim2.fromOffset(30,34)
 arrow.Visible=false
 local cyan=Color3.fromRGB(135,232,250)
 local violet=Color3.fromRGB(126,97,200)
 for y=0,27 do
  local width=if y<=20 then 1+y*.95 elseif y<22 then 14 else 5
  for layer=1,3 do
   local stripe=frame(arrow,"Edge")
   stripe.Position=UDim2.fromOffset(15,3+y)
   stripe.AnchorPoint=Vector2.new(.5,0)
   stripe.Size=UDim2.fromOffset(width+({7,3,0})[layer],1)
   stripe.BackgroundColor3=if layer==3 then Color3.new(1,1,1) else cyan:Lerp(violet,y/27)
   stripe.BackgroundTransparency=if layer==1 then .8 else 0
  end
 end
 local tip=workspace.CurrentCamera.ViewportSize/2
 local forward=Vector2.new(0,-1)
 local function pose(point,direction)
  forward=direction
  tip=point
  local center=tip-forward*14
  arrow.Position=UDim2.fromOffset(center.X,center.Y)
  arrow.Rotation=math.deg(math.atan2(forward.Y,forward.X))+90
 end
 local function trail(a,b)
  local length=(b-a).Magnitude
  if length<1 then return end
  local line=frame(gui,"Trail")
  line.AnchorPoint=Vector2.new(.5,.5)
  line.Position=UDim2.fromOffset((a.X+b.X)/2,(a.Y+b.Y)/2)
  line.Size=UDim2.fromOffset(length+1,3)
  line.Rotation=math.deg(math.atan2(b.Y-a.Y,b.X-a.X))
  line.BackgroundColor3=cyan
  line.BackgroundTransparency=.25
  line.ZIndex=0
  tween:Create(line,TweenInfo.new(.21),{BackgroundTransparency=1,BackgroundColor3=violet}):Play()
  game:GetService("Debris"):AddItem(line,.22)
 end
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
  arrow.Visible=true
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
   local tail=tip-forward*26
   pose(left:Lerp(right,u),if tangent.Magnitude>.0001 then tangent.Unit else forward)
   trail(tail,tip-forward*26)
  until elapsed>=duration
  task.wait(math.clamp(options.leadTime or .12,0,5))
  finish=pointFor(button)
  pose(finish,forward)
  native:SendMouseButton(finish,Enum.UserInputType.MouseButton1,true,0)
  mousePoint=finish
  run.RenderStepped:Wait()
  native:SendMouseButton(finish,Enum.UserInputType.MouseButton1,false,0)
  mousePoint=nil
  local pulse=frame(gui,"Pulse")
  pulse.AnchorPoint=Vector2.new(.5,.5)
  pulse.Position=UDim2.fromOffset(finish.X,finish.Y)
  pulse.Size=UDim2.fromOffset(8,8)
  Instance.new("UICorner",pulse).CornerRadius=UDim.new(.5,0)
  local stroke=Instance.new("UIStroke",pulse)
  stroke.Color=cyan
  tween:Create(pulse,TweenInfo.new(.3),{Size=UDim2.fromOffset(32,32)}):Play()
  tween:Create(stroke,TweenInfo.new(.3),{Transparency=1}):Play()
  game:GetService("Debris"):AddItem(pulse,.32)
  task.wait(math.clamp(options.lingerTime or .25,0,5))
  return finish
 end
 local panel=frame(gui,"Keys")
 panel.Position=UDim2.new(0,16,1,-56)
 panel.Size=UDim2.new(1,-32,0,36)
 local layout=Instance.new("UIListLayout",panel)
 layout.FillDirection=Enum.FillDirection.Horizontal
 layout.SortOrder=Enum.SortOrder.LayoutOrder
 layout.Padding=UDim.new(0,5)
 local caps,held={},{}
 local function keyCode(key)
  if typeof(key)=="string" then key=Enum.KeyCode[key] end
  assert(typeof(key)=="EnumItem" and key.EnumType==Enum.KeyCode,"Expected Roblox KeyCode")
  return key
 end
 local function addKey(key,label)
  key=keyCode(key)
  if caps[key] then return caps[key] end
  local cap=Instance.new("TextLabel")
  cap.Name=key.Name
  cap.Text=label or key.Name
  cap.Size=UDim2.fromOffset(math.max(36,12+#cap.Text*9),34)
  cap.BackgroundColor3=Color3.fromRGB(31,80,85)
  cap.TextColor3=Color3.new(1,1,1)
  cap.TextSize=16
  cap.Font=Enum.Font.GothamBold
  cap.LayoutOrder=#panel:GetChildren()
  cap.BackgroundTransparency=.8
  cap.TextTransparency=.8
  cap.Active=false
  cap.Interactable=false
  Instance.new("UICorner",cap).CornerRadius=UDim.new(0,7)
  cap.Parent=panel
  caps[key]=cap
  return cap
 end
 local function setKey(key,pressed,label)
  key=keyCode(key)
  local cap=addKey(key,label)
  if (held[key]==true)==pressed then return end
  native:SendKey(pressed,key,false)
  held[key]=pressed or nil
  cap.BackgroundColor3=if pressed then Color3.fromRGB(24,137,151) else Color3.fromRGB(31,80,85)
  tween:Create(cap,TweenInfo.new(if pressed then 0 else .12),{BackgroundTransparency=if pressed then 0 else .8,TextTransparency=if pressed then 0 else .8}):Play()
 end
 local function cleanup()
  for key in pairs(held) do pcall(function() native:SendKey(false,key,false) end) end
  if mousePoint then pcall(function() native:SendMouseButton(mousePoint,Enum.UserInputType.MouseButton1,false,0) end) end
  gui:Destroy()
 end
 return {click=click,addKey=addKey,keyDown=function(k,l) setKey(k,true,l) end,keyUp=function(k) setKey(k,false) end,cleanup=cleanup}
end)()`;
export function withVirtualPointer(clientCode) {
  return `${pointerSource}\nlocal result=table.pack(pcall(function()\n${clientCode}\nend))\nGaxiaVirtualInput.cleanup()\nif not result[1] then error(result[2],0) end\nreturn table.unpack(result,2,result.n)`;
}
