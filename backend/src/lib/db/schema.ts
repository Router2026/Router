import { pgTable, text, integer, boolean, timestamp, jsonb, real, pgEnum, serial, numeric, varchar, customType, index, primaryKey, vector, char, date, doublePrecision, bigserial, uuid } from "drizzle-orm/pg-core";

const tsvector = customType<{ data: string }>({
  dataType() { return "tsvector"; },
});

export const poiCategoryEnum = pgEnum("poi_category", [
  "restaurant",
  "coffee_trail",
  "hiking_trail",
  "attraction",
  "campsite",
]);

export const travelerTypeEnum = pgEnum("traveler_type", [
  "couple",
  "friends",
  "family",
  "solo",
]);

export const pois = pgTable("pois", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull().unique(),
  category: poiCategoryEnum("category").notNull(),
  region: text("region").notNull(),
  description: text("description").notNull(),
  address: text("address").notNull(),
  latitude: real("latitude").notNull(),
  longitude: real("longitude").notNull(),
  subRegion: text("sub_region"),
  visitDurationMinutes: integer("visit_duration_minutes").default(60),
  openingHours: text("opening_hours"),
  sourceUrl: text("source_url"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const dataSources = pgTable("data_sources", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  category: poiCategoryEnum("category").notNull(),
  sourceUrl: text("source_url").notNull(),
  syncCadenceHours: integer("sync_cadence_hours").notNull().default(168), // weekly default
  lastSyncedAt: timestamp("last_synced_at"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const trips = pgTable("trips", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  uuid: text("uuid").notNull().unique().$defaultFn(() => crypto.randomUUID()),
  travelerType: travelerTypeEnum("traveler_type").notNull(),
  groupSize: integer("group_size").notNull(),
  durationDays: integer("duration_days").notNull(),
  poiCategories: text("poi_categories").array().notNull(),
  poiAreas: text("poi_areas").array().notNull().default(["galilee", "jerusalem"]),
  poiSubAreas: text("poi_sub_areas").array().notNull().default([]),
  dayStartTime: text("day_start_time").notNull().default("09:00"),
  dayEndTime: text("day_end_time").notNull().default("20:00"),
  difficulty: text("difficulty").notNull().default("moderate"),
  startLatitude: real("start_latitude"),
  startLongitude: real("start_longitude"),
  generatedPlan: jsonb("generated_plan").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Types inferred from schema
export type Poi = typeof pois.$inferSelect;
export type NewPoi = typeof pois.$inferInsert;
export type DataSource = typeof dataSources.$inferSelect;
export type NewDataSource = typeof dataSources.$inferInsert;
export type Trip = typeof trips.$inferSelect;
export type NewTrip = typeof trips.$inferInsert;

// ── Router App Tables ─────────────────────────────────────────────────────────

export const regions = pgTable("regions", {
  id:           serial("id").primaryKey(),
  name:         varchar("name", { length: 100 }).notNull(),
  nameEn:       varchar("name_en", { length: 100 }).notNull(),
  slug:         varchar("slug", { length: 100 }).notNull().unique(),
  centerLat:    numeric("center_lat", { precision: 10, scale: 6 }).notNull(),
  centerLng:    numeric("center_lng", { precision: 10, scale: 6 }).notNull(),
  zoom:         integer("zoom").notNull().default(11),
  radiusMeters: integer("radius_meters").notNull().default(25000),
  color:        varchar("color", { length: 7 }).notNull().default("#16a34a"),
  // geom column (GEOMETRY) managed via raw SQL only
  createdAt:    timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const locations = pgTable("locations", {
  id:              serial("id").primaryKey(),
  name:            varchar("name", { length: 255 }).notNull(),
  description:     text("description"),
  category:        varchar("category", { length: 100 }).notNull().default("טבע"),
  regionId:        integer("region_id").references(() => regions.id),
  latitude:        numeric("latitude", { precision: 10, scale: 7 }).notNull(),
  longitude:       numeric("longitude", { precision: 10, scale: 7 }).notNull(),
  images:          jsonb("images").notNull().default([]),
  mainImage:       text("main_image"),
  source:          varchar("source", { length: 50 }).notNull().default("manual"),
  sourceId:        varchar("source_id", { length: 255 }),
  // No default since migration 0030: NULL = not rated, never a made-up "בינוני"
  difficulty:      varchar("difficulty", { length: 50 }),
  durationMinutes: integer("duration_minutes"),
  // Migration 0033: true only when a person (admin edit, community submission) set the value;
  // import defaults stay false and the app does not show them.
  difficultyVerified: boolean("difficulty_verified").notNull().default(false),
  durationVerified:   boolean("duration_verified").notNull().default(false),
  hasWater:        boolean("has_water").default(false),
  hasShade:        boolean("has_shade").default(false),
  accessible:      boolean("accessible").default(false),
  // No default since migration 0025: NULL = no rating, never a made-up 4.0
  averageRating:   numeric("average_rating", { precision: 3, scale: 2 }),
  // Google rating, written only by the admin Google refresh; show with Google attribution (0025)
  googleRating:      numeric("google_rating", { precision: 2, scale: 1 }),
  googleRatingCount: integer("google_rating_count"),
  googleMapsUri:     text("google_maps_uri"),
  googleWebsite:     text("google_website"),
  googlePhone:       varchar("google_phone", { length: 50 }),
  googleOpeningHours: jsonb("google_opening_hours"),
  googleSyncedAt:    timestamp("google_synced_at", { withTimezone: true }),
  // Router users' rating from location_ratings, kept in step by a DB trigger — never write it directly (0025)
  userRatingAvg:     numeric("user_rating_avg", { precision: 3, scale: 2 }),
  userRatingCount:   integer("user_rating_count").notNull().default(0),
  photoCredit:     varchar("photo_credit", { length: 255 }),
  isFeatured:      boolean("is_featured").default(false),
  // FALSE = coordinates not from a precise source (migration 0010); excluded from route planning
  coordsVerified:  boolean("coords_verified").notNull().default(true),
  // TRUE = water is unreliable (dry most of the year); see migration 0012
  waterSeasonal:   boolean("water_seasonal").notNull().default(false),
  // 'wikipedia' (CC BY-SA: show attribution) | 'facts' | null = human-written (migration 0011)
  descriptionSource:    varchar("description_source", { length: 20 }),
  descriptionSourceUrl: text("description_source_url"),
  uploadedBy:      varchar("uploaded_by", { length: 255 }),
  googlePlaceId:   varchar("google_place_id", { length: 255 }),
  // search_vec is a tsvector generated by a DB trigger — select only, never insert
  searchVec:       tsvector("search_vec"),
  // geom column (GEOGRAPHY Point) managed via raw SQL only
  createdAt:       timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt:       timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

export const routes = pgTable("routes", {
  id:                 serial("id").primaryKey(),
  name:               varchar("name", { length: 255 }).notNull(),
  description:        text("description"),
  regionId:           integer("region_id").references(() => regions.id),
  userId:             integer("user_id").references(() => routerUsers.id),
  totalDistanceKm:    numeric("total_distance_km", { precision: 6, scale: 2 }),
  totalDurationHours: numeric("total_duration_hours", { precision: 4, scale: 1 }),
  difficulty:         varchar("difficulty", { length: 50 }).default("בינוני"),
  groupType:          varchar("group_type", { length: 100 }).default("משפחה"),
  style:              varchar("style", { length: 100 }).default("טבע"),
  /** How the trip agents built the day (migration 0013); null for hand-built routes. */
  why:                text("why"),
  /** Weather and safety for the trip day, from the trip agents (migration 0024); null otherwise. */
  conditions:         jsonb("conditions"),
  /** Where the day starts and ends (migration 0035). Private to the route's people. */
  dayFrame:           jsonb("day_frame"),
  /** 'ai' | 'manual' (migration 0036); null for routes saved before it: unknown. */
  plannedBy:          varchar("planned_by", { length: 10 }),
  viewsCount:         integer("views_count").notNull().default(0),
  savesCount:         integer("saves_count").notNull().default(0),
  // What the creator says about the route; null = not said.
  bestSeasons:        text("best_seasons").array(),
  entryCost:          varchar("entry_cost", { length: 10 }),
  needsBooking:       boolean("needs_booking"),
  isCircular:         boolean("is_circular"),
  /** 'pending' | 'approved' | 'rejected' (migration 0037). */
  reviewStatus:       varchar("review_status", { length: 10 }),
  reviewedBy:         integer("reviewed_by"),
  reviewedAt:         timestamp("reviewed_at", { withTimezone: true }),
  createdAt:          timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (t) => [
  // user_id already indexed as idx_routes_user (migration 0003)
  index("idx_routes_user").on(t.userId),
  // Default sort for all listings — added in migration 0006
  index("routes_created_at_idx").on(t.createdAt),
  // Region join/filter — added in migration 0006
  index("routes_region_id_idx").on(t.regionId),
]);

export const routeStops = pgTable("route_stops", {
  id:              serial("id").primaryKey(),
  routeId:         integer("route_id").notNull().references(() => routes.id),
  locationId:      integer("location_id").references(() => locations.id),
  poiName:         varchar("poi_name", { length: 255 }),
  orderIndex:      integer("order_index").notNull().default(0),
  arrivalTime:     varchar("arrival_time", { length: 10 }),
  durationMinutes: integer("duration_minutes").default(60),
  smartInsight:    text("smart_insight"),
  /** Why this stop is here, at this time (migration 0013). */
  reason:          text("reason"),
  /** Position of a stop that is not in `locations` (migration 0035). */
  customLat:       doublePrecision("custom_lat"),
  customLng:       doublePrecision("custom_lng"),
  /** The user fixed this stop's place, time and length (migration 0035). */
  isPinned:        boolean("is_pinned").notNull().default(false),
  createdAt:       timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (t) => [
  // route_id already indexed as idx_route_stops_route (migration 0001)
  index("idx_route_stops_route").on(t.routeId),
  // Composite: covers WHERE route_id = $1 ORDER BY order_index in one scan — migration 0006
  index("route_stops_route_id_order_idx").on(t.routeId, t.orderIndex),
]);

export const routerUsers = pgTable("users", {
  id:           serial("id").primaryKey(),
  email:        varchar("email", { length: 255 }).unique(),
  fullName:     varchar("full_name", { length: 255 }),
  displayName:  varchar("display_name", { length: 255 }),
  /** 'router' = the official Router badge (migration 0036). */
  badgeType:    varchar("badge_type", { length: 20 }),
  reportsCount: integer("reports_count").default(0),
  reviewsCount: integer("reviews_count").default(0),
  tripsCount:   integer("trips_count").default(0),
  // Paid-plan groundwork (0034); read only when PAYMENTS_ENABLED=true (lib/billing).
  plan:          varchar("plan", { length: 20 }).notNull().default("free"),
  planExpiresAt: timestamp("plan_expires_at", { withTimezone: true }),
  createdAt:    timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const subscriptions = pgTable("subscriptions", {
  id:                     serial("id").primaryKey(),
  userId:                 integer("user_id").notNull().references(() => routerUsers.id, { onDelete: "cascade" }),
  provider:               varchar("provider", { length: 30 }).notNull(),
  providerCustomerId:     varchar("provider_customer_id", { length: 255 }),
  providerSubscriptionId: varchar("provider_subscription_id", { length: 255 }).notNull(),
  plan:                   varchar("plan", { length: 20 }).notNull(),
  status:                 varchar("status", { length: 20 }).notNull(),
  currentPeriodEnd:       timestamp("current_period_end", { withTimezone: true }),
  createdAt:              timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:              timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const syncJobs = pgTable("sync_jobs", {
  id:                 varchar("id", { length: 100 }).primaryKey(),
  source:             varchar("source", { length: 50 }).notNull(),
  status:             varchar("status", { length: 20 }).notNull().default("pending"),
  totalLocations:     integer("total_locations").default(0),
  processedLocations: integer("processed_locations").default(0),
  errorMessage:       text("error_message"),
  startedAt:          timestamp("started_at", { withTimezone: true }),
  completedAt:        timestamp("completed_at", { withTimezone: true }),
  createdAt:          timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const reviews = pgTable("reviews", {
  id:           serial("id").primaryKey(),
  // unique (user_id, location_id) where location_id is set — one rating per user per place (0025)
  userId:       integer("user_id").notNull().references(() => routerUsers.id),
  locationId:   integer("location_id").references(() => locations.id),
  poiName:      varchar("poi_name", { length: 255 }),
  reviewerName: varchar("reviewer_name", { length: 255 }).notNull().default("אנונימי"),
  rating:       integer("rating").notNull(),
  content:      text("content").notNull(),
  createdAt:    timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const communityReports = pgTable("community_reports", {
  id:           serial("id").primaryKey(),
  locationId:   integer("location_id").references(() => locations.id),
  poiName:      varchar("poi_name", { length: 255 }),
  reportType:   varchar("report_type", { length: 100 }).notNull(),
  severity:     varchar("severity", { length: 50 }).notNull().default("בינונית"),
  content:      text("content").notNull(),
  reporterName: varchar("reporter_name", { length: 255 }).notNull().default("אנונימי"),
  upvotes:      integer("upvotes").notNull().default(0),
  createdAt:    timestamp("created_at", { withTimezone: true }).defaultNow(),
});

// Following, saves, views, notifications (migration 0036); AI costs and credits (migration 0037).
// Read and written with raw SQL in lib/users, lib/public-trips, lib/notifications and lib/ai-credits.
export const userFollows = pgTable("user_follows", {
  followerId: integer("follower_id").notNull().references(() => routerUsers.id, { onDelete: "cascade" }),
  followedId: integer("followed_id").notNull().references(() => routerUsers.id, { onDelete: "cascade" }),
  createdAt:  timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.followerId, t.followedId] })]);

export const routeSaves = pgTable("route_saves", {
  userId:    integer("user_id").notNull().references(() => routerUsers.id, { onDelete: "cascade" }),
  routeId:   integer("route_id").notNull().references(() => routes.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.routeId] })]);

export const aiSpendDays = pgTable("ai_spend_days", {
  day:         date("day").primaryKey(),
  spentUsd:    numeric("spent_usd", { precision: 12, scale: 6 }).notNull().default("0"),
  reservedUsd: numeric("reserved_usd", { precision: 12, scale: 6 }).notNull().default("0"),
  warnedAt:    timestamp("warned_at", { withTimezone: true }),
  stoppedAt:   timestamp("stopped_at", { withTimezone: true }),
});

export const creditWallets = pgTable("credit_wallets", {
  userId:    integer("user_id").primaryKey().references(() => routerUsers.id, { onDelete: "cascade" }),
  balance:   integer("balance").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** How the planner is used (migration 0039): understood, planned, failed, corrected. */
export const plannerEvents = pgTable("planner_events", {
  id:             bigserial("id", { mode: "number" }).primaryKey(),
  conversationId: uuid("conversation_id").notNull(),
  userId:         integer("user_id").references(() => routerUsers.id, { onDelete: "cascade" }),
  kind:           varchar("kind", { length: 20 }).notNull(),
  data:           jsonb("data").notNull().default({}),
  createdAt:      timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** AI planning requests that run in the background (migration 0040); raw SQL in lib/plan-jobs/store.ts. */
export const planJobs = pgTable("plan_jobs", {
  id:           uuid("id").primaryKey(),
  userId:       integer("user_id").notNull().references(() => routerUsers.id, { onDelete: "cascade" }),
  kind:         varchar("kind", { length: 10 }).notNull(),
  status:       varchar("status", { length: 10 }).notNull().default("running"),
  title:        varchar("title", { length: 200 }).notNull().default(""),
  asked:        varchar("asked", { length: 500 }).notNull().default(""),
  request:      jsonb("request").notNull(),
  view:         jsonb("view"),
  steps:        jsonb("steps").notNull().default([]),
  draft:        jsonb("draft"),
  result:       jsonb("result"),
  errorCode:    varchar("error_code", { length: 40 }),
  errorMessage: varchar("error_message", { length: 500 }),
  runId:        uuid("run_id"),
  routeId:      integer("route_id").references(() => routes.id, { onDelete: "set null" }),
  notifyEmail:  boolean("notify_email").notNull().default(false),
  watchedAt:    timestamp("watched_at", { withTimezone: true }),
  createdAt:    timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt:   timestamp("finished_at", { withTimezone: true }),
});

// Embeddings for hybrid search — see migrations/0009_location_embeddings.sql.
// Dimension must match EMBEDDING_DIMENSIONS used when calling the embedding API.
export const locationEmbeddings = pgTable("location_embeddings", {
  locationId:  integer("location_id").primaryKey().references(() => locations.id, { onDelete: "cascade" }),
  embedding:   vector("embedding", { dimensions: 768 }).notNull(),
  contentHash: char("content_hash", { length: 64 }).notNull(),
  model:       varchar("model", { length: 100 }).notNull(),
  updatedAt:   timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Router inferred types
export type Region = typeof regions.$inferSelect;
export type Location = typeof locations.$inferSelect;
export type Route = typeof routes.$inferSelect;
export type RouteStop = typeof routeStops.$inferSelect;
export type RouterUser = typeof routerUsers.$inferSelect;
export type SyncJob = typeof syncJobs.$inferSelect;
export type Review = typeof reviews.$inferSelect;
export type CommunityReport = typeof communityReports.$inferSelect;
export type LocationEmbedding = typeof locationEmbeddings.$inferSelect;
