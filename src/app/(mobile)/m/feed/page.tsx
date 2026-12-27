import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuctionFeedGrid } from "@/components/features/auction/AuctionFeedGrid";
import { AuctionFilterSidebar } from "@/components/features/auction/AuctionFilterSidebar";
import { LIVE_AUCTION_ENABLED } from "@/lib/featureFlags";

export const metadata: Metadata = { title: "실시간 경매", alternates: { canonical: "/feed" } };

export default function MobileFeedPage() {
  if (!LIVE_AUCTION_ENABLED) {
    return (
      <div className="mx-auto max-w-md px-6 py-16 text-center">
        <h1 className="text-lg font-bold">실시간 경매 준비 중</h1>
        <p className="mt-2 text-sm text-muted">현재 즉시 구매 상품을 먼저 만나보실 수 있습니다.</p>
        <Link className="mt-5 inline-block border border-ink px-4 py-2 text-xs font-bold" href="/m/shop">
          즉시 구매 보러가기
        </Link>
      </div>
    );
  }
  return <div><AuctionFilterSidebar saleType="auction" surface="mobile" /><Suspense fallback={<div className="min-h-64" />}><AuctionFeedGrid basePath="/m" saleType="auction" surface="mobile" title="오늘의 실시간 경매" /></Suspense></div>;
}
