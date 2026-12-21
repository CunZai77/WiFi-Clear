include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-wificlear
PKG_VERSION:=1.2.0.6
PKG_RELEASE:=3
PKG_LICENSE:=PolyForm-Noncommercial-1.0.0

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-wificlear
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=WiFi Clear router dashboard
  DEPENDS:=+luci-base +lua +libubus-lua +luci-lib-jsonc +luci-lib-nixio +luci-lib-ip
  PKGARCH:=all
endef

define Build/Prepare
endef

define Build/Compile
endef

define Package/luci-app-wificlear/install
	$(CP) ./files/* $(1)/
endef

$(eval $(call BuildPackage,luci-app-wificlear))
