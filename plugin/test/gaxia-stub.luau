--!strict
-- The types of the Gaxia packages a kit may use, for skill-examples.mjs: the packages themselves ship as a
-- binary (server/assets/gaxia/payload.rbxm). Taken from skills/gaxia-packages/playbooks/api. When a kit uses
-- another package or function, copy its type here.

export type Connection = { Disconnect: (self: Connection) -> (), Connected: boolean }
export type Signal<T...> = {
	Fire: (self: Signal<T...>, T...) -> (),
	Connect: (self: Signal<T...>, fn: (T...) -> ()) -> Connection,
	Once: (self: Signal<T...>, fn: (T...) -> ()) -> Connection,
	DisconnectAll: (self: Signal<T...>) -> (),
	Destroy: (self: Signal<T...>) -> (),
	Wait: (self: Signal<T...>) -> T...,
}
type SignalLike = { Connect: (self: any, fn: (...any) -> ...any) -> any }
type Trackable = Instance | RBXScriptConnection | thread | ((...any) -> ...any) | { Destroy: (self: any) -> () } | { Disconnect: (self: any) -> () }
export type Trove = {
	Extend: (self: Trove) -> Trove,
	Connect: (self: Trove, signal: SignalLike | RBXScriptSignal, fn: (...any) -> ...any) -> RBXScriptConnection | Connection,
	Add: <T>(self: Trove, object: T & Trackable, cleanupMethod: string?) -> T,
	Remove: <T>(self: Trove, object: T & Trackable) -> boolean,
	Clean: (self: Trove) -> (),
	AttachToInstance: (self: Trove, instance: Instance) -> RBXScriptConnection,
	Destroy: (self: Trove) -> (),
}

return {
	Signal = { new = (nil :: any) :: <T...>() -> Signal<T...> },
	Trove = { new = (nil :: any) :: () -> Trove },
}
