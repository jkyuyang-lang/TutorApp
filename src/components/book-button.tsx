"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";

interface BookButtonProps {
  href: string;
  children: React.ReactNode;
  className?: string;
  size?: "default" | "sm" | "md" | "lg";
  variant?: "default" | "outline" | "ghost" | "link" | "destructive";
}

let cachedRole: string | null = null;

export function BookButton({ href, children, className, size, variant }: BookButtonProps) {
  const [isTutor, setIsTutor] = useState(false);
  const [showModal, setShowModal] = useState(false);

  useEffect(() => {
    if (cachedRole !== null) {
      setIsTutor(cachedRole === "tutor");
      return;
    }
    async function checkRole() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("profiles")
        .select("role")
        .eq("user_id", user.id)
        .single();
      cachedRole = data?.role ?? "";
      setIsTutor(data?.role === "tutor");
    }
    checkRole();
  }, []);

  if (isTutor) {
    return (
      <>
        <Button
          className={`opacity-50 cursor-not-allowed ${className ?? ""}`}
          size={size}
          variant={variant}
          onClick={() => setShowModal(true)}
        >
          {children}
        </Button>
        <Dialog open={showModal} onOpenChange={setShowModal}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Booking unavailable</DialogTitle>
              <DialogDescription>
                You cannot book your own lesson. Please log in with a client account to book a lesson.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose>
                <Button variant="outline" size="sm">Close</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <Button className={className} size={size} variant={variant} render={<Link href={href} />}>
      {children}
    </Button>
  );
}
