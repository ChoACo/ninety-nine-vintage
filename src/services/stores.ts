import "server-only";

import { cache } from "react";
import { createSupabasePublicClient, createSupabaseServerClients } from "@/lib/supabase/server";
import { mapPublishedProduct, type PublishedProduct } from "@/services/products";

export interface PublicStore {
  id: string;
  slug: string;
  name: string;
  description: string;
}

export const fetchActiveStores = cache(async (): Promise<PublicStore[]> => {
  // Use service client strictly projected to public-safe columns (id, slug, name, description)
  // so anon column-level ACL restrictions on description/is_active do not fail with 42501.
  const { admin } = createSupabaseServerClients();
  const { data, error } = await admin
    .from("stores")
    .select("id, slug, name, description")
    .eq("is_active", true)
    .order("name");
  if (error) throw new Error("숍 목록을 불러오지 못했습니다.");
  return (data ?? []).map((store) => ({
    id: store.id,
    slug: store.slug,
    name: store.name,
    description: store.description ?? "",
  }));
});

export async function fetchStoreBySlug(slug: string): Promise<PublicStore | null> {
  const stores = await fetchActiveStores();
  return stores.find((store) => store.slug === slug) ?? null;
}

export async function fetchStoreProducts(storeId: string, saleType?: "auction" | "fixed"): Promise<PublishedProduct[]> {
  const verifier = createSupabasePublicClient();
  let query = verifier.from("products").select("*").eq("store_id", storeId).eq("status", "active").lte("publish_at", new Date().toISOString());
  if (saleType) query = query.eq("sale_type", saleType);
  const { data, error } = await query.order("publish_at", { ascending: false }).limit(100);
  if (error) throw new Error("숍 상품을 불러오지 못했습니다.");
  return (data ?? []).map(mapPublishedProduct);
}
