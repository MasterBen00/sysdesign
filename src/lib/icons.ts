import type { Component } from 'vue'
import { Archive, Cog, Database, Globe, ListOrdered, MemoryStick, Plug, Search, Server, ShieldCheck, Split, Users, Zap } from 'lucide-vue-next'
import type { ComponentKind } from '@shared/sim/types'

export const KIND_ICON: Record<ComponentKind, Component> = {
  client: Users,
  dns: Globe,
  cdn: Zap,
  loadBalancer: Split,
  apiGateway: ShieldCheck,
  service: Server,
  cache: MemoryStick,
  database: Database,
  queue: ListOrdered,
  worker: Cog,
  objectStorage: Archive,
  search: Search,
  externalApi: Plug,
}

/** Accent hue per category, used for the icon tile tint. */
export const KIND_TINT: Record<ComponentKind, string> = {
  client: '#a78bfa',
  dns: '#22d3ee',
  cdn: '#22d3ee',
  loadBalancer: '#5b8cff',
  apiGateway: '#5b8cff',
  service: '#7c6cff',
  cache: '#f472b6',
  database: '#34d399',
  queue: '#fbbf24',
  worker: '#fbbf24',
  objectStorage: '#34d399',
  search: '#34d399',
  externalApi: '#94a3b8',
}
