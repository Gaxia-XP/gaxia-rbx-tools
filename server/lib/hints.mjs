/**
 * server/lib/hints.mjs
 * Hints added to failed plugin results so the error points at the fix. Pure.
 *
 * serviceHint: a `script run` / `playtest run` that failed and whose code calls
 * GetService with a name that isn't a Roblox service. GetService returns nil
 * for some unknown names ("attempt to index nil with ...") and errors with
 * "'X' is not a valid Service name" for others; either way the hint names the
 * closest real service.
 */

// Services GetService accepts: ReflectionService's *Service classes (Studio,
// 2026-12), the ones without the suffix, and the plugin-only ones that
// reflection hides. A name missing here only costs a wrong "did you mean" on a
// call that already failed.
export const SERVICES = new Set([
  // without the Service suffix
  "Workspace", "Players", "Lighting", "ReplicatedFirst", "ReplicatedStorage", "ServerStorage", "StarterGui",
  "StarterPack", "StarterPlayer", "Teams", "Chat", "Debris", "Selection", "CoreGui",
  "NetworkClient", "NetworkServer", "Stats", "TestService",
  // plugin / Studio only
  "StudioDeviceSimulatorService", "StudioService", "StudioTestService", "PluginGuiService", "PluginDebugService",
  "ChangeHistoryService", "ScriptEditorService", "StudioAssetService", "DraggerService", "CoreScriptSyncService",
  "AssetManagerService", "ScriptCloneWatcher",
  // real services ReflectionService doesn't name *Service
  "ContentProvider", "KeyframeSequenceProvider", "AnimationClipProvider", "ScriptContext", "VirtualInputManager",
  "VirtualUser", "Visit", "NetworkSettings", "PhysicsSettings",
  // ReflectionService classes named *Service
  ..."AdService AnalyticsService AnimationFromVideoCreatorService AssetService AuroraScriptService AvatarCreationService AvatarEditorService BadgeService BrowserService CaptureService CollectionService CommerceService ConfigService ConfigureServerService ContextActionService ControllerService CookiesService CreatorStoreService DataStoreService EncodingService ExperienceNotificationService FeatureMatchingService FlagStandService FriendService GamePassService GamepadService GenerationService GenericChallengeService GeometryService GroupService GuiService GuidRegistryService HapticService HeapProfilerService HeightmapImporterService HttpRbxApiService HttpService InsertService InstanceExtensionsService InstanceRegistryService IntegrityService JointsService KeyboardService LinkedInstanceService LocalizationService LogService LoginService LuaWebService MLService MarketplaceService MatchmakingService MaterialService MemStorageService MemoryStoreService MessagingService MicroProfilerService ModerationService MomentsService MouseService NotificationService OpenCloudService PackageService PathfindingService PermissionsService PhysicsService PlacesService PlayerDataService PlayerViewService PluginManagementService PointsService PolicyService PopLatencyService ProcessInstancePhysicsService ProximityPromptService PublishService QueueService RecommendationService ReflectionService RemoteCommandService RunService SceneAnalysisService ScriptProfilerService ScriptService SerializationService ServerScriptService ServiceVisibilityService SessionCheckService SocialService SoundService SpawnerService StartupMessageService StylingService TeleportService TextBoxService TextChatService TextService TimerService TouchInputService TraceRouteService TweenService UGCValidationService UIDragDetectorService UniqueIdLookupService UserInputService UserService VRService VRStatusService VideoCaptureService VideoScreenCaptureService VideoService VisualizationModeService VoiceChatService".split(" "),
]);

// A service a tool already drives: the hint names the tool too.
const TOOL_FOR = {
  StudioDeviceSimulatorService: "view device (or `device` on playtest start/run) sets the phone view without code",
};

function distance(a, b) {
  a = a.toLowerCase();
  b = b.toLowerCase();
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** The real service closest to `name` (case-insensitive edit distance). */
export function closestService(name) {
  let best = null;
  let bestD = Infinity;
  for (const s of SERVICES) {
    const d = distance(name, s);
    if (d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

// The failure texts of a run result: its error, the client's, and error-level
// logs (playtest run's `errors` also holds warnings, which don't count).
function failures(r) {
  const out = [];
  const add = (v) => typeof v === "string" && v && out.push(v);
  add(r.error);
  if (r.ok === false || r.success === false) add(r.output);
  if (r.client && typeof r.client === "object") add(r.client.error);
  for (const e of Array.isArray(r.errors) ? r.errors : []) if (e && e.level === "error") add(e.message);
  return out;
}

/**
 * A hint for a failed run whose code asks GetService for a name that isn't a
 * service, or null.
 * @param {object} result  the plugin's result
 * @param {object} payload the command's payload (`code`, `client_code`)
 */
export function serviceHint(result, payload) {
  if (!result || typeof result !== "object" || !payload || typeof payload !== "object") return null;
  const texts = failures(result);
  if (texts.length === 0) return null;
  const names = new Set();
  for (const t of texts) for (const m of t.matchAll(/'([A-Za-z_]\w*)' is not a valid Service name/g)) names.add(m[1]);
  // A name only from the code (no runtime word on it) counts when the run failed on a nil value,
  // which is what an unknown name's nil service leads to
  const nilFailure = texts.some((t) => /\bnil\b/.test(t));
  for (const code of nilFailure ? [payload.code, payload.client_code] : []) {
    if (typeof code !== "string") continue;
    for (const m of code.matchAll(/GetService\s*\(\s*["']([A-Za-z_]\w*)["']\s*\)/g)) names.add(m[1]);
  }
  const notes = [];
  for (const n of names) {
    if (SERVICES.has(n)) continue;
    const real = closestService(n);
    notes.push(`"${n}" is not a Roblox service (GetService gives nil or errors); did you mean "${real}"?${TOOL_FOR[real] ? ` ${TOOL_FOR[real]}.` : ""}`);
  }
  return notes.length ? notes.join(" ") : null;
}
