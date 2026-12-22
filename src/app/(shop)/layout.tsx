import { PcLayout } from "@/components/layout/PcLayout";
import { LivePulseBar } from "@/components/pulse/LivePulseBar";

export default function ShopLayout({ children, modal }: Readonly<{ children: React.ReactNode; modal: React.ReactNode }>) {
  return (
    <PcLayout>
      <LivePulseBar />
      {children}
      {modal}
    </PcLayout>
  );
}
