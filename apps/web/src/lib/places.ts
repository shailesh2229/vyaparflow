"use client";
import { useEffect, useState } from "react";
import { useData, useOrg } from "./org";
export type Place = { id: string; name: string; address: string | null; isDefault: boolean; products: number; value?: number };
/** Shops and godowns. Most businesses have one, and then nothing about locations is shown. */
export function usePlaces() {
  const { data } = useData<Place[]>("products", "/locations");
  return { places: data ?? [], several: (data?.length ?? 0) > 1 };
}
/** The location this counter sells from, remembered on this device. */
export function useCounter() {
  const { org } = useOrg(), { places, several } = usePlaces(), key = `vyapar.counter.${org.id}`, [saved, setSaved] = useState<string | null>(null);
  useEffect(() => { try { setSaved(localStorage.getItem(key)); } catch { /* private mode */ } }, [key]);
  const place = places.find((p) => p.id === saved) ?? places.find((p) => p.isDefault) ?? places[0];
  return { places, several, place, choose: (id: string) => { setSaved(id); try { localStorage.setItem(key, id); } catch { /* private mode */ } } };
}
