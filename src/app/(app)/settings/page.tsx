"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { CardContent } from "@/components/ui/card";
import { CollapsibleCard } from "@/components/collapsible-card";
import { LoadingPlaceholder } from "@/components/loading-placeholder";
import { ManageLearners } from "@/components/manage-learners";
import { ProfileForm } from "@/components/profile-form";
import { ChangePasswordForm } from "@/components/change-password-form";
import { SectionNav } from "@/components/section-nav";

export default function SettingsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);

  useEffect(() => {
    async function loadProfile() {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.push("/login");
        return;
      }

      const { data } = await supabase
        .from("profiles")
        .select("id, role")
        .eq("user_id", user.id)
        .single();

      if (data) {
        setProfileId(data.id);
        setRole(data.role);
      }
      setLoading(false);
    }
    loadProfile();
  }, [router]);

  const sections = useMemo(() => {
    const s = [{ id: "profile", label: "Profile" }];
    if (role !== "tutor") s.push({ id: "learners", label: "Learners" });
    s.push({ id: "password", label: "Password" });
    return s;
  }, [role]);

  if (loading || !profileId) {
    return <LoadingPlaceholder />;
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Settings</h1>
      <div className="flex gap-8">
        <SectionNav sections={sections} />
        <div className="flex-1 min-w-0 space-y-6">
          <ProfileForm profileId={profileId} sectionId="profile" />
          {role !== "tutor" && (
            <CollapsibleCard id="learners" title="Learners" description="Manage your learners.">
              <CardContent>
                <ManageLearners profileId={profileId} />
              </CardContent>
            </CollapsibleCard>
          )}
          <ChangePasswordForm sectionId="password" />
        </div>
      </div>
    </div>
  );
}
