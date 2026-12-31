import { table, integer } from "sdk/db"
export const counters = table("counters", {
  id: integer("id").primaryKey(),
  seen: integer("seen").notNull().default(0),
})
