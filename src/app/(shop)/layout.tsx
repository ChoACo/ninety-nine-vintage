import { PcLayout } from "@/components/layout/PcLayout";
import { LivePulseBar } from "@/components/pulse/LivePulseBar";
import { LivePulseToast } from "@/components/pulse/LivePulseToast";
import { PulseFeedProvider } from "@/components/pulse/PulseFeedProvider";

export default function ShopLayout({
  children,
  modal,
}: Readonly<{ children: React.ReactNode; modal: React.ReactNode }>) {
  return (
    <PulseFeedProvider>
      <PcLayout>
        <LivePulseBar />
        {children}
        {modal}
        <LivePulseToast />
      </PcLayout>
    </PulseFeedProvider>
  );
}
