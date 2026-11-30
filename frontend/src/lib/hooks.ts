import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { apiDelete, apiGet, apiPost } from "./api";
import { apiErrorMessage } from "./format";
import type { Plan, Summary, User } from "./types";

export function useMe() {
  const q = useQuery({ queryKey: ["me"], queryFn: () => apiGet<User | null>("/auth/me"), retry: false, staleTime: 60_000 });
  return { user: q.isError ? null : (q.data ?? null), loading: q.isLoading };
}

export function useSummary(enabled: boolean) {
  return useQuery({ queryKey: ["summary"], queryFn: () => apiGet<Summary>("/me/summary"), enabled, retry: false });
}

const RANK: Record<Plan, number> = { free: 0, essential: 1, premium: 2 };
export function hasPlan(user: User | null, plan: Plan) {
  if (!user) return false;
  if (user.role !== "customer") return true;
  return RANK[user.plan] >= RANK[plan];
}

export function useFavourite() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { user } = useMe();
  const summary = useSummary(!!user);
  const ids = new Set(summary.data?.favourite_ids ?? []);
  const m = useMutation({
    mutationFn: ({ id, on }: { id: string; on: boolean }) => (on ? apiPost("/me/favourites", { property_id: id }) : apiDelete(`/me/favourites/${id}`)),
    onSuccess: (_d, v) => {
      toast.success(v.on ? "Added to Favourites — you'll be alerted to reserve-price reductions" : "Removed from Favourites");
      qc.invalidateQueries({ queryKey: ["summary"] });
      qc.invalidateQueries({ queryKey: ["favourites"] });
      qc.invalidateQueries({ queryKey: ["property"] });
    },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });
  const toggle = (id: string) => {
    if (!user) {
      toast.info("Sign in to save properties to Favourites");
      nav("/login");
      return;
    }
    m.mutate({ id, on: !ids.has(id) });
  };
  return { isFav: (id: string) => ids.has(id), toggle, pending: m.isPending };
}

// Compare selection persists in localStorage so it survives navigation between Explore, Favourites and Compare.
const KEY = "aiq_compare";
export function getCompare(): string[] {
  try { return JSON.parse(localStorage.getItem(KEY) || "[]") as string[]; } catch { return []; }
}
export function toggleCompare(id: string): string[] {
  const cur = getCompare();
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-4);
  localStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new Event("aiq-compare"));
  return next;
}
