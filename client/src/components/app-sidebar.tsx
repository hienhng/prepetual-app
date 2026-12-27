import { useState, useRef, useEffect } from "react";
import { useLocation, Link } from "wouter";
import { 
  Home, 
  LayoutDashboard, 
  Archive, 
  Plus, 
  BookOpen,
  Info,
  Mail,
  LogOut,
  User,
  Globe,
  ChevronsLeft,
  ChevronsRight,
  PanelRight,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Compass,
  HelpCircle,
  Newspaper,
  Settings,
  Folders,
  ChartLine,
  FolderOpen,
  Pin,
  PinOff,
  MoreHorizontal,
  Pencil
} from "lucide-react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useQuizNavigationGuard } from "@/lib/quiz-navigation-guard";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/useAuth";
import { queryClient } from "@/lib/queryClient";
import { ThemeToggle } from "@/components/theme-toggle";
import { LanguageToggle } from "@/components/language-toggle";
import { useLanguage } from "@/lib/language-context";
import logoImage from "@assets/image_1765894870887.png";
import type { Folder } from "@shared/schema";

const primaryNavItems = [
  {
    title: "Dashboard",
    url: "/dashboard",
    icon: LayoutDashboard,
  },
  {
    title: "Create",
    url: "/create",
    icon: Plus,
  },
  {
    title: "My Library",
    url: "/history",
    icon: Folders,
  },
  {
    title: "Discover",
    url: "/feed",
    icon: Compass,
  },
];

const secondaryNavItems = [
  {
    title: "Progress",
    url: "/progress",
    icon: ChartLine,
  },
  {
    title: "Results",
    url: "/results", // Dummy path or use #
    icon: BookOpen, // Or FileText
  },
];


export function AppSidebar() {
  const [location] = useLocation();
  const { user } = useAuth();
  const { state, toggleSidebar, isMobile } = useSidebar();
  const { handleLinkClick } = useQuizNavigationGuard();
  const { toast } = useToast();
  const { t } = useLanguage();
  const isCollapsed = state === "collapsed";
  const [renamingFolder, setRenamingFolder] = useState<Folder | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const renameInputRef = useRef<HTMLInputElement>(null);

  const { data: allFolders = [] } = useQuery<Folder[]>({
    queryKey: ["/api/folders"],
    enabled: !!user,
  });

  const sortedSidebarFolders = [...allFolders].sort((a, b) => {
    if (a.pinnedToSidebar && !b.pinnedToSidebar) return -1;
    if (!a.pinnedToSidebar && b.pinnedToSidebar) return 1;
    return 0;
  });

  useEffect(() => {
    if (renamingFolder && renameInputRef.current) {
      setTimeout(() => renameInputRef.current?.focus(), 100);
    }
  }, [renamingFolder]);

  const togglePinMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest("PATCH", `/api/folders/${id}/pin`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/folders"] });
    },
    onError: () => {
      toast({ title: "Error", description: t("sidebar.failedTogglePin"), variant: "destructive" });
    },
  });

  const renameFolderMutation = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      return apiRequest("PATCH", `/api/folders/${id}`, { name });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/folders"] });
      setRenamingFolder(null);
      setRenameValue("");
      toast({ title: t("sidebar.folderRenamed") });
    },
    onError: () => {
      toast({ title: "Error", description: t("sidebar.failedRenameFolder"), variant: "destructive" });
    },
  });

  const openRenameDialog = (folder: Folder) => {
    setRenamingFolder(folder);
    setRenameValue(folder.name);
  };

  const handleRenameSubmit = () => {
    if (!renameValue.trim() || !renamingFolder) return;
    renameFolderMutation.mutate({ id: renamingFolder.id, name: renameValue.trim() });
  };

  const getInitials = () => {
    if (user?.username) {
      return user.username[0].toUpperCase();
    }
    if (user?.email) {
      return user.email[0].toUpperCase();
    }
    return t("common.user").charAt(0);
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
    window.location.href = "/";
  };

  const handleNavClick = (e: React.MouseEvent, path: string) => {
    handleLinkClick(e, path);
  };

  const mobileNavItems = [
    {
      title: "Dashboard",
      url: "/dashboard",
      icon: LayoutDashboard,
    },
    {
      title: "My Library",
      url: "/history",
      icon: Folders,
    },
    {
      title: "Create",
      url: "/create",
      icon: Plus,
      center: true,
    },
    {
      title: "Discover",
      url: "/feed",
      icon: Compass,
    },
    {
      title: "Progress",
      url: "/progress",
      icon: ChartLine,
    },
  ];

  if (isMobile) {
    return (
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 w-[calc(100%-2.5rem)] max-w-[420px] z-50 md:hidden transition-all duration-500 animate-in slide-in-from-bottom-10 fade-in zoom-in-95">
        {/* Background Nav Bar */}
        <div 
          className="absolute inset-0 w-full h-[72px] rounded-[2rem] bg-background/80 backdrop-blur-2xl border border-border/50 shadow-[0_8px_32px_rgba(0,0,0,0.1)] dark:shadow-[0_8px_32px_rgba(0,0,0,0.4)]"
        />

        {/* Nav Items Container */}
        <div className="relative w-full h-[72px] flex items-center justify-between px-2">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const active = location === item.url;
            const isCenter = item.center;

            if (isCenter) {
              return (
                <div key={item.title} className="relative flex-1 flex items-center justify-center h-full">
                  <Link
                    href={item.url}
                    onClick={(e) => handleNavClick(e, item.url)}
                    aria-label={t(
                      `sidebar.${
                        item.title === "Dashboard"
                          ? "dashboard"
                          : item.title === "Create"
                          ? "create"
                          : item.title === "My Library"
                          ? "yourQuizzes"
                          : item.title === "Discover"
                          ? "discover"
                          : "progress"
                      }`
                    )}
                    data-testid={`mobile-nav-${item.title.toLowerCase().replace(/\s+/g, '-')}`}
                    className="relative flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md shadow-primary/40 transition-transform duration-300 hover:scale-105 active:scale-95 z-10"
                  >
                    {active && (
                      <span className="absolute inset-0 rounded-full border-4 border-primary animate-ping [animation-iteration-count:1] [animation-duration:0.6s] opacity-0" />
                    )}
                    <Icon 
                      key={active ? 'active' : 'inactive'} 
                      className={`h-6 w-6 relative z-10 ${active ? "animate-in zoom-in-50 duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]" : ""}`} 
                    />
                  </Link>
                </div>
              );
            }

            return (
              <Link
                key={item.title}
                href={item.url}
                onClick={(e) => handleNavClick(e, item.url)}
                aria-label={t(
                  `sidebar.${
                    item.title === "Dashboard"
                      ? "dashboard"
                      : item.title === "Create"
                      ? "create"
                      : item.title === "My Library"
                      ? "yourQuizzes"
                      : item.title === "Discover"
                      ? "discover"
                      : "progress"
                  }`
                )}
                data-testid={`mobile-nav-${item.title.toLowerCase().replace(/\s+/g, '-')}`}
                className="group relative flex flex-col items-center justify-center flex-1 h-full rounded-[1.5rem] text-muted-foreground hover:text-foreground transition-all duration-300 ease-out active:scale-95"
              >
                <Icon className={`transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] h-6 w-6 ${active ? "-translate-y-2 text-primary" : "group-hover:-translate-y-1 group-hover:text-foreground"}`} />
                {active && (
                  <span className="absolute bottom-3 w-1.5 h-1.5 rounded-full bg-primary animate-in zoom-in-50 slide-in-from-bottom-2 duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]" />
                )}
              </Link>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="p-3">
        <div className={`flex items-center gap-2 ${isCollapsed ? 'justify-center' : 'justify-between'}`}>
          {isCollapsed ? (
            <button
              onClick={toggleSidebar}
              className="hidden md:flex items-center justify-center w-8 h-8 rounded-md cursor-pointer transition-all relative group/logo select-none"
              data-testid="sidebar-expand-toggle"
            >
              <img 
                src={logoImage} 
                alt="Expand Sidebar" 
                draggable={false}
                className="w-8 h-8 min-w-8 min-h-8 rounded-full object-cover flex-shrink-0 group-hover/logo:opacity-0 transition-opacity"
              />
              <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover/logo:opacity-100 transition-opacity bg-sidebar-accent rounded-md">
                <PanelLeftOpen className="h-4 w-4" />
              </div>
            </button>
          ) : (
            <Link href="/dashboard" className="flex items-center gap-2 select-none" onClick={(e) => handleNavClick(e, "/dashboard")}>
              <img 
                src={logoImage} 
                alt="Prepetual Logo" 
                draggable={false}
                className="w-8 h-8 min-w-8 min-h-8 rounded-full object-cover flex-shrink-0"
              />
              <span className="pb-1 text-xl font-brand text-foreground whitespace-nowrap hidden sm:inline">prepetual</span>
            </Link>
          )}
          {!isCollapsed && (
            <Button 
              variant="ghost" 
              size="icon"
              onClick={toggleSidebar}
              className="hidden md:flex"
              data-testid="sidebar-collapse-toggle"
            >
              <PanelLeftClose className="h-4 w-4" />
            </Button>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{t("sidebar.menu")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {primaryNavItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton 
                    asChild 
                    isActive={location === item.url}
                    tooltip={t(`sidebar.${item.title === "Dashboard" ? "dashboard" : item.title === "Create" ? "create" : item.title === "My Library" ? "yourQuizzes" : "discover"}`)}
                  >
                    <Link href={item.url} onClick={(e) => handleNavClick(e, item.url)} data-testid={`sidebar-link-${item.title.toLowerCase().replace(/\s+/g, '-')}`}>
                      <item.icon className="w-4 h-4" />
                      <span>{t(`sidebar.${item.title === "Dashboard" ? "dashboard" : item.title === "Create" ? "create" : item.title === "My Library" ? "yourQuizzes" : "discover"}`)}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>{t("sidebar.analysis")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {secondaryNavItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton 
                    asChild 
                    isActive={location === item.url}
                    tooltip={t(item.title === "Progress" ? "sidebar.progress" : "sidebar.results")}
                  >
                    <Link href={item.url} onClick={(e) => handleNavClick(e, item.url)} data-testid={`sidebar-link-${item.title.toLowerCase().replace(/\s+/g, '-')}`}>
                      <item.icon className="w-4 h-4" />
                      <span>{t(item.title === "Progress" ? "sidebar.progress" : "sidebar.results")}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>{t("sidebar.folders")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {sortedSidebarFolders.length > 0 ? (
                sortedSidebarFolders.map((folder) => (
                  <SidebarMenuItem key={folder.id} className="group/pinned relative">
                    <SidebarMenuButton
                      asChild
                      isActive={location === `/folder/${folder.id}`}
                      tooltip={folder.name}
                    >
                      <Link
                        href={`/folder/${folder.id}`}
                        onClick={(e) => handleNavClick(e, `/folder/${folder.id}`)}
                        data-testid={`sidebar-pinned-folder-${folder.id}`}
                      >
                        <FolderOpen className="w-4 h-4" />
                        <span>{folder.name}</span>
                      </Link>
                    </SidebarMenuButton>
                    {!isCollapsed && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            className="absolute right-1 top-1/2 -translate-y-1/2 h-6 w-6 flex items-center justify-center rounded-xl opacity-0 group-hover/pinned:opacity-100 focus:opacity-100 data-[state=open]:opacity-100 hover:bg-sidebar-accent/90 transition-all z-10"
                            onClick={(e) => e.stopPropagation()}
                            data-testid={`button-folder-actions-${folder.id}`}
                          >
                            <MoreHorizontal className="h-4 w-4 text-sidebar-foreground" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent side="right" align="start">
                          <DropdownMenuItem onClick={() => openRenameDialog(folder)}>
                            <Pencil className="h-3.5 w-3.5 mr-2" />
                            {t("common.rename")}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => togglePinMutation.mutate(folder.id)}>
                            {folder.pinnedToSidebar ? (
                              <>
                                <PinOff className="h-3.5 w-3.5 mr-2" />
                                {t("sidebar.unpinFromTop")}
                              </>
                            ) : (
                              <>
                                <Pin className="h-3.5 w-3.5 mr-2" />
                                {t("sidebar.pinToTop")}
                              </>
                            )}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </SidebarMenuItem>
                ))
              ) : (
                !isCollapsed && (
                  <div className="px-4 py-2 text-xs text-muted-foreground italic">
                    {t("sidebar.noFolders")}
                  </div>
                )
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

      </SidebarContent>

      <SidebarFooter className={`space-y-1 overflow-hidden ${isCollapsed ? 'p-1' : 'p-3'}`}>
        <div className={`flex items-center gap-2 w-full ${isCollapsed ? 'flex-col' : 'justify-between'}`}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className={`gap-2 min-w-0 ${isCollapsed ? 'justify-center w-10 h-6 p-0' : 'justify-start px-1 flex-1'}`} data-testid="sidebar-user-menu">
                <Avatar className="h-8 w-8 flex-shrink-0">
                  <AvatarImage src={user?.profileImageUrl || undefined} alt={user?.username || "User"} className="object-cover" />
                  <AvatarFallback>{getInitials()}</AvatarFallback>
                </Avatar>
                {!isCollapsed && (
                  <div className="flex-1 text-left overflow-hidden">
                    <p className="text-sm font-medium truncate">
                      {user?.username || t("common.user")}
                    </p>
                  </div>
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              
              
              <DropdownMenuItem asChild>
                <Link href="/settings" onClick={(e) => handleNavClick(e, "/settings")} data-testid="sidebar-settings">
                  <Settings className="h-4 w-4 mr-2" />
                  {t("sidebar.settings")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/help" onClick={(e) => handleNavClick(e, "/help")} data-testid="sidebar-help">
                  <HelpCircle className="h-4 w-4 mr-2" />
                  {t("sidebar.helpCenter")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/changelog" onClick={(e) => handleNavClick(e, "/changelog")} data-testid="sidebar-changelog">
                  <Newspaper className="h-4 w-4 mr-2" />
                  {t("footer.changelog")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/contact" onClick={(e) => handleNavClick(e, "/contact")} data-testid="sidebar-contact">
                  <Mail className="h-4 w-4 mr-2" />
                  {t("sidebar.contactUs")}
                </Link>
              </DropdownMenuItem>
              
              <DropdownMenuSeparator />
              
              <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive" data-testid="sidebar-logout">
                <LogOut className="h-4 w-4 mr-2" />
                {t("sidebar.signOut")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          
          <div className={`${isCollapsed ? 'flex' : 'hidden md:flex'} items-center gap-1`}>
            
            <ThemeToggle />
          </div>
        </div>
      </SidebarFooter>
      <Dialog open={!!renamingFolder} onOpenChange={(open) => { if (!open) { setRenamingFolder(null); setRenameValue(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("sidebar.renameFolder")}</DialogTitle>
            <DialogDescription>{t("sidebar.renameFolderDescription")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); handleRenameSubmit(); }}>
            <Input
              ref={renameInputRef}
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              placeholder={t("sidebar.folderName")}
              data-testid="input-rename-folder"
            />
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={() => { setRenamingFolder(null); setRenameValue(""); }}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={!renameValue.trim() || renameFolderMutation.isPending} data-testid="button-rename-folder-submit">
                {renameFolderMutation.isPending ? t("common.renaming") : t("common.rename")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Sidebar>
  );
}
